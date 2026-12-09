import { google } from "googleapis";
import Student from "../models/student.models.js";
import { logError } from "./logger.js";
import { retryWithBackoff } from "./retryWithBackoff.js";

// Format DD/MM/YYYY
export const formatDateDDMMYYYY = (dateString) => {
  if (!dateString || dateString === "Not Set") return "Not Set";

  const date = new Date(dateString);

  if (Number.isNaN(date.getTime())) {
    return dateString;
  }

  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const year = date.getFullYear();

  return `${day}/${month}/${year}`;
};

// Google Sheets client is built lazily, on first actual use, instead of at
// module import time. Importing this module (directly or transitively --
// four controllers pull it in, and most routes pull in one of those) must
// not require Google credentials to be present; only code paths that
// genuinely talk to Google Sheets should. Memoized so repeated calls, across
// however many functions in this file invoke it per request, reuse the same
// authenticated client instead of re-authenticating every time -- the same
// "one client for the module's lifetime" behavior the old top-level
// construction had, just deferred to first use instead of import.
let sheetsClient = null;

const getSheets = () => {
  if (!sheetsClient) {
    const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    const privateKey = process.env.GOOGLE_PRIVATE_KEY;

    if (!email || !privateKey || !SHEET_ID) {
      throw new Error(
        "Missing Google Sheets environment variables."
      );
    }

    const authClient = new google.auth.GoogleAuth({
      credentials: {
        client_email: email,
        private_key: privateKey.replace(/\\n/g, "\n"),
      },
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });

    sheetsClient = google.sheets({
      version: "v4",
      auth: authClient,
    });
  }

  return sheetsClient;
};

// Get Sheet ID by Sheet Name
export const getSheetIdByName = async (sheetName) => {
  const sheetInfo = await getSheets().spreadsheets.get({
    spreadsheetId: SHEET_ID,
  });

  const sheet = sheetInfo.data.sheets.find(
    (sh) => sh.properties.title === sheetName
  );

  return sheet?.properties?.sheetId;
};

const SHEET_ID = process.env.GOOGLE_SHEET_ID;

// SHEET HEADERS
export const headers = [
  "Submission Timestamp",
  "Roll No",
  "Student ID",
  "Student Name",
  "Email",
  "Gender",
  "Class",
  "Date of Birth",
  "Stream",
  "Target",
  "Father Name",
  "Mother Name",
  "Permanent Address",
  "Present Address",
  "Parent Mobile",
  "Student Mobile",
  "Whatsapp Mobile",
  "Previous School",
  "Previous Percentage",
  "Test Centre",
  "Study Centre",
  "Scholarship Offered",
  "Scholarship Details",
  "Passport Photo URL",
  "Identity Photo URL",
];

/* ---------------------------------------------------------
   1️⃣ AUTO-CREATE SHEET TAB IF MISSING
--------------------------------------------------------- */
export const ensureSheetExists = async (sheetName) => {
  try {
    // Retried as one whole unit (read-check-then-create), not as separate
    // calls: a retry re-verifies existence first, so if a prior attempt's
    // create secretly succeeded, the retry's own `if (exists) return;`
    // correctly no-ops instead of attempting to recreate the tab (which the
    // Sheets API would reject anyway, since duplicate tab names aren't
    // allowed -- a second layer of protection against duplication).
    await retryWithBackoff(async () => {
      const sheetInfo = await getSheets().spreadsheets.get({
        spreadsheetId: SHEET_ID,
      });

      const exists = sheetInfo.data.sheets?.some(
        (sh) => sh.properties.title === sheetName
      );

      if (exists) return; // already exists

      // Create new sheet
      await getSheets().spreadsheets.batchUpdate({
        spreadsheetId: SHEET_ID,
        requestBody: {
          requests: [
            { addSheet: { properties: { title: sheetName } } }
          ],
        },
      });

      // Add headers
      await getSheets().spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A1`,
        valueInputOption: "RAW",
        requestBody: { values: [headers] },
      });

      console.log(`🆕 Created sheet: ${sheetName}`);
    });
  } catch (err) {
    logError("[GoogleSheets] ensureSheetExists", err);
    throw err;
  }
};

/* ---------------------------------------------------------
   2️⃣ APPEND STUDENT TO GOOGLE SHEET
   Senior → PCM / PCB tabs
   Junior → Class 8 / Class 9 / Class 10 tabs
--------------------------------------------------------- */
export const getTargetSheet = (student) => {
  const juniorTransitions = [
    "7th to 8th",
    "8th to 9th",
    "9th to 10th",
  ];

  const seniorTransitions = [
    "10th to 11th",
    "11th to 12th",
  ];

  if (seniorTransitions.includes(student.classMoving)) {
    if (student.stream === "PCM") return "PCM";
    if (student.stream === "PCB") return "PCB";
    throw new Error("Invalid stream for senior registration");
  }

  if (juniorTransitions.includes(student.classMoving)) {
    if (student.stream) {
      throw new Error("Junior registration must not have a stream");
    }

    return student.classMoving;
  }

  throw new Error("Invalid class transition");
};

export const appendToGoogleSheet = async (student) => {
  try {
    const targetSheet = getTargetSheet(student);

    // Ensure tab exists
    await ensureSheetExists(targetSheet);

    const row = [
      student.submittedAt?.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) || "",
      student.rollNo || "",
      student.studentId || "",
      student.studentName || "",
      student.email || "",
      student.gender || "",
      student.classMoving || "",
      student.dateOfBirth ? formatDateDDMMYYYY(student.dateOfBirth) : "",
      student.stream || "",
      student.target || "",
      student.fatherName || "",
      student.motherName || "",
      student.permanentAddress || "",
      student.presentAddress || "",
      student.parentMobile || "",
      student.studentMobile || "",
      student.whatsappMobile || "",
      student.previousSchool || "",
      student.previousResultPercentage || "",
      student.testCentre || "",
      student.studyCentre || "",
      student.scholarshipOffered ? "Yes" : "No",
      student.scholarshipDetails || "",
      student.passportPhotoURL || "",
      student.identityPhotoURL || "",
    ];

    // Append row -- deliberately NOT retried. Unlike the other Sheets
    // operations in this file, `append` has no dedup mechanism: if a first
    // attempt's request actually reached Google and succeeded but the
    // acknowledgment was lost, a retry would submit this row a second time,
    // creating a genuine duplicate registration row. Left exactly as
    // reliable/unreliable as it was before this change.
    await getSheets().spreadsheets.values.append({
      spreadsheetId: SHEET_ID,
      range: `${targetSheet}!A1`,
      valueInputOption: "RAW",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: [row] },
    });

    console.log(`🟢 Appended student to ${targetSheet}`);
  } catch (error) {
    logError("[GoogleSheets] appendToGoogleSheet", error);
    throw error;
  }
};

/* ---------------------------------------------------------
   3️⃣ UPDATE SHEETS AFTER ROLL NO. GENERATION
   Senior → PCM / PCB tabs
   Junior → Class 8 / Class 9 / Class 10 tabs
--------------------------------------------------------- */
const convertStudentToRow = (s) => [
  s.submittedAt?.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) || "",
  s.rollNo || "",
  s.studentId || "",
  s.studentName || "",
  s.email || "",
  s.gender || "",
  s.classMoving || "",
  s.dateOfBirth ? formatDateDDMMYYYY(s.dateOfBirth) : "",
  s.stream || "",
  s.target || "",
  s.fatherName || "",
  s.motherName || "",
  s.permanentAddress || "",
  s.presentAddress || "",
  s.parentMobile || "",
  s.studentMobile || "",
  s.whatsappMobile || "",
  s.previousSchool || "",
  s.previousResultPercentage || "",
  s.testCentre || "",
  s.studyCentre || "",
  s.scholarshipOffered ? "Yes" : "No",
  s.scholarshipDetails || "",
  s.passportPhotoURL || "",
  s.identityPhotoURL || "",
];

const updateSheetForGroup = async (sheetName, query) => {
  await ensureSheetExists(sheetName);

  const students = await Student.find(query)
    .sort({ rollNo: 1 })
    .lean();

  await retryWithBackoff(async () => {
    // Clear previous contents, including rows left over from older data.
    await getSheets().spreadsheets.values.clear({
      spreadsheetId: SHEET_ID,
      range: `${sheetName}!A:Z`,
    });

    // Write the current database state.
    await getSheets().spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `${sheetName}!A1`,
      valueInputOption: "RAW",
      requestBody: {
        values: [
          headers,
          ...students.map(convertStudentToRow),
        ],
      },
    });
  });
};

export const updatePCMAndPCB = async () => {
  try {
    // Senior transitions share sheets by stream.
    await updateSheetForGroup("PCM", {
      classMoving: { $in: ["10th to 11th", "11th to 12th"] },
      stream: "PCM",
    });

    await updateSheetForGroup("PCB", {
      classMoving: { $in: ["10th to 11th", "11th to 12th"] },
      stream: "PCB",
    });

    // Each junior transition has its own sheet.
    const juniorTransitions = [
      "7th to 8th",
      "8th to 9th",
      "9th to 10th",
    ];

    for (const classMoving of juniorTransitions) {
      await updateSheetForGroup(classMoving, {
        classMoving,
        stream: null,
      });
    }

    console.log("All five registration sheets updated.");
  } catch (error) {
    logError("[GoogleSheets] updatePCMAndPCB", error);
    throw error;
  }
};


/* ---------------------------------------------------------
   4️⃣ DELETE STUDENT FROM GOOGLE SHEET
   Uses stream for senior, classMoving for junior
--------------------------------------------------------- */
export const deleteStudentFromSheet = async (studentId, stream, classMoving) => {
  try {
    const sheetName = getTargetSheet({
      stream,
      classMoving,
    });

    // Ensure sheet exists
    await ensureSheetExists(sheetName);

    // Retried as one whole unit (read rows -> find row -> delete row), not
    // as a standalone retry on just the final delete call: a retry re-reads
    // current rows first, so if a prior attempt secretly succeeded, the
    // fresh read correctly finds the row already gone (rowIndex === -1) and
    // no-ops -- instead of deleting whatever row has since shifted into that
    // now-stale index.
    await retryWithBackoff(async () => {
      // Read all rows
      const response = await getSheets().spreadsheets.values.get({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A:Z`,
      });

      const rows = response.data.values || [];
      if (rows.length <= 1) {
        console.log(`⚠ No data found in sheet: ${sheetName}`);
        return;
      }

      // Student ID is column C → index 2
      const rowIndex = rows.findIndex((row) => row[2] === studentId);

      if (rowIndex === -1) {
        console.log(`⚠ Student ID ${studentId} not found in ${sheetName}`);
        return;
      }

      // Get the actual sheetId
      const sheetId = await getSheetIdByName(sheetName);

      await getSheets().spreadsheets.batchUpdate({
        spreadsheetId: SHEET_ID,
        requestBody: {
          requests: [
            {
              deleteDimension: {
                range: {
                  sheetId,
                  dimension: "ROWS",
                  startIndex: rowIndex,
                  endIndex: rowIndex + 1,
                },
              },
            },
          ],
        },
      });

      console.log(`🗑️ Deleted student ${studentId} from sheet ${sheetName}`);
    });

  } catch (error) {
    logError("[GoogleSheets] deleteStudentFromSheet", error);
    throw error;
  }
};

/* ---------------------------------------------------------
   5️⃣ CLEAR ROLL NUMBERS FROM SHEET
   Supports both stream-based (PCM/PCB) and class-based tabs
--------------------------------------------------------- */
export const clearRollNumbersFromSheet = async (stream) => {
  try {
    const sheetName = stream === "PCM" ? "PCM" : "PCB";

    // Ensure sheet exists
    await ensureSheetExists(sheetName);

    // Fetch all students from that stream
    const students = await Student.find({ stream }).sort({ studentName: 1 }).lean();

    // Create rows with rollNo cleared (empty string)
    const convertCleared = (s) => [
      s.submittedAt?.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) || "",
      "", // Roll No - CLEARED
      s.studentId || "",
      s.studentName || "",
      s.email || "",
      s.gender || "",
      s.classMoving || "",
      s.dateOfBirth ? formatDateDDMMYYYY(s.dateOfBirth) : "",
      s.stream || "",
      s.target || "",
      s.fatherName || "",
      s.motherName || "",
      s.permanentAddress || "",
      s.presentAddress || "",
      s.parentMobile || "",
      s.studentMobile || "",
      s.whatsappMobile || "",
      s.previousSchool || "",
      s.previousResultPercentage || "",
      s.testCentre || "",
      s.studyCentre || "",
      s.scholarshipOffered ? "Yes" : "No",
      s.scholarshipDetails || "",
      s.passportPhotoURL || "",
      s.identityPhotoURL || "",
    ];

    // Update the sheet with cleared roll numbers (full-tab replace --
    // retrying reproduces the identical end state, no duplication risk)
    await retryWithBackoff(async () => {
      await getSheets().spreadsheets.values.clear({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A:Z`,
      });

      await getSheets().spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `${sheetName}!A1`,
        valueInputOption: "RAW",
        requestBody: {
          values: [headers, ...students.map(convertCleared)],
        },
      });
    });

    console.log(`🟢 Cleared roll numbers for ${stream} stream in Google Sheet`);
  } catch (error) {
    logError("[GoogleSheets] clearRollNumbersFromSheet", error);
    throw error;
  }
};

/* ---------------------------------------------------------
   6️⃣ CLEAR ROLL NUMBERS FROM CLASS-BASED SHEET (Junior mode)
--------------------------------------------------------- */
export const clearRollNumbersFromClassSheet = async (classGroup) => {
  try {
    await ensureSheetExists(classGroup);

    const students = await Student.find({ classMoving: classGroup, stream: null }).sort({ studentName: 1 }).lean();

    const convertCleared = (s) => [
      s.submittedAt?.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) || "",
      "", // Roll No - CLEARED
      s.studentId || "",
      s.studentName || "",
      s.email || "",
      s.gender || "",
      s.classMoving || "",
      s.dateOfBirth ? formatDateDDMMYYYY(s.dateOfBirth) : "",
      s.stream || "",
      s.target || "",
      s.fatherName || "",
      s.motherName || "",
      s.permanentAddress || "",
      s.presentAddress || "",
      s.parentMobile || "",
      s.studentMobile || "",
      s.whatsappMobile || "",
      s.previousSchool || "",
      s.previousResultPercentage || "",
      s.testCentre || "",
      s.studyCentre || "",
      s.scholarshipOffered ? "Yes" : "No",
      s.scholarshipDetails || "",
      s.passportPhotoURL || "",
      s.identityPhotoURL || "",
    ];

    // Full-tab replace -- retrying reproduces the identical end state, no
    // duplication risk.
    await retryWithBackoff(async () => {
      await getSheets().spreadsheets.values.clear({
        spreadsheetId: SHEET_ID,
        range: `${classGroup}!A:Z`,
      });

      await getSheets().spreadsheets.values.update({
        spreadsheetId: SHEET_ID,
        range: `${classGroup}!A1`,
        valueInputOption: "RAW",
        requestBody: {
          values: [headers, ...students.map(convertCleared)],
        },
      });
    });

    console.log(`🟢 Cleared roll numbers for ${classGroup} in Google Sheet`);
  } catch (error) {
    logError("[GoogleSheets] clearRollNumbersFromClassSheet", error);
    throw error;
  }
};