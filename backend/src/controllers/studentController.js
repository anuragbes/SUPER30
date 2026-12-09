import "dotenv/config";
import Student from "../models/student.models.js";
import Counter from "../models/counter.models.js";
import { appendToGoogleSheet } from "../utils/googleSheets.js";
import { logError, logActivity } from "../utils/logger.js";
import { rejectRequest } from "../utils/rejectRequest.js";
import { uploadBufferToCloudinary, cloudinary } from "../middlewares/upload.js";
import { retryWithBackoff } from "../utils/retryWithBackoff.js";
import { recordAuditLog } from "../utils/auditLog.js";
import {
  CLASS_MOVING_VALUES,
  SENIOR_CLASS_MOVING_VALUES,
  STREAM_VALUES,
} from "../constants/registrationMode.js";

// Fields a student is allowed to submit during registration. Anything else on
// the Student schema (rollNo, admitCardGenerated, admitCardSent,
// admitCardProvider, admitCardSentAt, studentId, submittedAt, clerkUserId, ...)
// is system/admin-managed and must never come from client input. New schema
// fields are excluded by default unless explicitly added here.
export const STUDENT_ALLOWED_FIELDS = [
  "studentName",
  "gender",
  "classMoving",
  "dateOfBirth",
  "stream",
  "target",
  "fatherName",
  "motherName",
  "email",
  "permanentAddress",
  "presentAddress",
  "parentMobile",
  "studentMobile",
  "whatsappMobile",
  "previousSchool",
  "previousResultPercentage",
  "testCentre",
  "studyCentre",
  "scholarshipOffered",
  "scholarshipDetails",
];

// Builds a new object containing only the allow-listed keys present on `source`.
// Iterating the allow-list (not `source`'s own keys) means unexpected keys
// (e.g. `rollNo`, `__proto__`) can never end up on the result.
export const pickAllowedFields = (source = {}, allowedFields) => {
  const picked = {};
  for (const field of allowedFields) {
    if (source[field] !== undefined) {
      picked[field] = source[field];
    }
  }
  return picked;
};

// Escapes regex metacharacters so a string can be safely used as a literal
// substring inside a MongoDB $regex query, instead of being interpreted as a
// regex pattern. Used both for the duplicate-registration check below and
// for the admin search in getAllStudents.
export const escapeRegex = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const validateRegistrationData = (body = {}) => {
  const { classMoving, stream } = body;

  if (!CLASS_MOVING_VALUES.includes(classMoving)) {
    return {
      valid: false,
      message: "Please select a valid class transition.",
    };
  }

  const isSenior = SENIOR_CLASS_MOVING_VALUES.includes(classMoving);

  if (isSenior && !STREAM_VALUES.includes(stream)) {
    return {
      valid: false,
      message: "Please select PCM or PCB for this class transition.",
    };
  }

  if (!isSenior && stream) {
    return {
      valid: false,
      message: "Stream is not applicable for this class transition.",
    };
  }

  return { valid: true };
};

export const registerStudent = async (req, res) => {
  try {
    const clerkUserId = req.clerkUserId;

    if (!clerkUserId) {
      return rejectRequest(req, res, 401, "missing_clerk_user_id", "Unauthorized");
    }

    // Validate class transition and stream selection.
    const validation = validateRegistrationData(req.body);

    if (!validation.valid) {
      return rejectRequest(
        req,
        res,
        400,
        "invalid_registration_data",
        validation.message
      );
    }

    if (
      !req.files?.passportPhoto?.[0] ||
      !req.files?.identityPhoto?.[0]
    ) {
      return rejectRequest(
        req,
        res,
        400,
        "missing_student_photos",
        "Both passport photo and identity photo are required."
      );
    }

    const duplicateConditions = [];

    if (req.body?.studentName && req.body?.fatherName && req.body?.dateOfBirth) {
      duplicateConditions.push({
        studentName: { $regex: new RegExp(`^${escapeRegex(req.body.studentName.trim())}$`, "i") },
        fatherName: { $regex: new RegExp(`^${escapeRegex(req.body.fatherName.trim())}$`, "i") },
        dateOfBirth: new Date(req.body.dateOfBirth)
      });
    }

    if (duplicateConditions.length > 0) {
      const existingStudent = await Student.findOne({ $or: duplicateConditions }).lean();
      if (existingStudent) {
        logActivity("DUPLICATE_REGISTRATION_ATTEMPT", {
          requestId: req.requestId,
          email: req.body?.email,
          clerkUserId
        }, req);
        return rejectRequest(req, res, 400, "duplicate_registration",
          "You have already registered for this exam");
      }
    }
    
    const studentData = pickAllowedFields(
      req.body,
      STUDENT_ALLOWED_FIELDS
    );

    // Junior transitions must always store stream as null.
    if (!SENIOR_CLASS_MOVING_VALUES.includes(studentData.classMoving)) {
      studentData.stream = null;
    }

    const newStudent = new Student({
      ...studentData,
      clerkUserId,
    });

    if (req.body.previousSchool === "Other") {
      const customSchool = req.body.customSchool?.trim();

      if (!customSchool) {
        return rejectRequest(
          req,
          res,
          400,
          "custom_school_required",
          "Please enter your previous school name."
        );
      }

      newStudent.previousSchool = customSchool;
    }

    // The two uploads read different buffers, write different fields, and
    // share no state -- safe to run concurrently instead of one after the
    // other. Promise.allSettled (not Promise.all) is deliberate: it lets us
    // observe BOTH outcomes even when one rejects, so that if one upload
    // succeeded while the other failed, the successful asset can be deleted
    // before the error propagates -- otherwise it would be orphaned on
    // Cloudinary with nothing that will ever reference it.
    const [passportOutcome, identityOutcome] = await Promise.allSettled([
      req.files?.passportPhoto?.[0]?.buffer
        ? uploadBufferToCloudinary(req.files.passportPhoto[0].buffer, "super30/passport")
        : null,
      req.files?.identityPhoto?.[0]?.buffer
        ? uploadBufferToCloudinary(req.files.identityPhoto[0].buffer, "super30/identity")
        : null,
    ]);

    const passportFailed = passportOutcome.status === "rejected";
    const identityFailed = identityOutcome.status === "rejected";

    if (passportFailed || identityFailed) {
      // Delete whichever upload actually succeeded (value is truthy only
      // when a real upload happened, not when no file was provided at all).
      // Deletion failures are logged, not rethrown -- the same
      // best-effort-cleanup contract already used by deletePoster's
      // Cloudinary cleanup -- so the response the client sees is always the
      // original upload failure, never a cleanup failure.
      if (!passportFailed && passportOutcome.value) {
        try {
          await retryWithBackoff(() => cloudinary.uploader.destroy(passportOutcome.value.public_id));
        } catch (cleanupError) {
          logError("[StudentController] registerStudent - Cloudinary cleanup (passport)", cleanupError, req);
        }
      }
      if (!identityFailed && identityOutcome.value) {
        try {
          await retryWithBackoff(() => cloudinary.uploader.destroy(identityOutcome.value.public_id));
        } catch (cleanupError) {
          logError("[StudentController] registerStudent - Cloudinary cleanup (identity)", cleanupError, req);
        }
      }
      // Preserves the original sequential ordering's error priority: passport
      // was always attempted/thrown first, so if both failed, its error wins.
      throw passportFailed ? passportOutcome.reason : identityOutcome.reason;
    }

    const passportUpload = passportOutcome.value;
    const identityUpload = identityOutcome.value;

    if (passportUpload) {
      newStudent.passportPhotoURL = passportUpload.secure_url;
    } else if (req.files?.passportPhoto?.[0]?.path) {
      // Fallback in case memoryStorage wasn't used correctly
      newStudent.passportPhotoURL = req.files.passportPhoto[0].path;
    }

    if (identityUpload) {
      newStudent.identityPhotoURL = identityUpload.secure_url;
    } else if (req.files?.identityPhoto?.[0]?.path) {
      newStudent.identityPhotoURL = req.files.identityPhoto[0].path;
    }

    try {
      await newStudent.save();
    } catch (saveError) {
      const uploadedImages = [
        passportUpload,
        identityUpload,
      ].filter(Boolean);

      await Promise.allSettled(
        uploadedImages.map((image) =>
          retryWithBackoff(() =>
            cloudinary.uploader.destroy(image.public_id)
          )
        )
      );

      throw saveError;
    }
    
    appendToGoogleSheet(newStudent).catch((error) => {
      logError(
        "[StudentController] Google Sheets background sync failed",
        error,
        req
      );
    });

    logActivity("REGISTER_SUCCESS", {
      requestId: req.requestId,
      studentId: newStudent.studentId,
      email: newStudent.email,
      stream: newStudent.stream || null,
      class: newStudent.classMoving || null,
      target: newStudent.target || null,
    }, req);

    res.status(201).json({
      message: "Registration successful",
      studentId: newStudent.studentId,
    });

  } catch (error) {
    logError("[StudentController] registerStudent", error, req);

    if (error.code === 11000) {
      return rejectRequest(req, res, 400, "duplicate_key_violation",
        "You have already registered for this exam. Multiple submissions are not allowed.");
    }
    res.status(500).json({ error: "Registration failed due to a server error. Please try again or contact support." });
  }
};

export const getAllStudents = async (req, res) => {
  try {
    const { search, stream, classMoving, target, status, page = 1 } = req.query;

    const limit = 50;
    const skip = (page - 1) * limit;

    const query = {};

    // Search
    if (search) {
      const escapedSearch = escapeRegex(search);
      query.$or = [
        { studentName: { $regex: escapedSearch, $options: "i" } },
        { studentId: { $regex: escapedSearch, $options: "i" } },
      ];
    }

    // Stream filter
    if (stream) query.stream = stream;

    // Class filter
    if (classMoving) query.classMoving = classMoving;

    // Target filter
    if (target) query.target = target;

    // Status filter
    if (status === "Generated") {
      query.admitCardGenerated = true;
      query.admitCardSent = { $ne: true };
    } else if (status === "Sent") {
      query.admitCardSent = true;
    } else if (status === "Pending") {
      query.admitCardGenerated = { $ne: true };
      query.admitCardSent = { $ne: true };
    }

    // Total students (for pagination)
    const totalStudents = await Student.countDocuments(query);

    // Paginated result
    const students = await Student.find(query)
      .sort({ studentId: 1 })
      .skip(skip)
      .limit(limit)
      .lean();

    res.status(200).json({
      success: true,
      data: students,
      totalStudents,
      totalPages: Math.ceil(totalStudents / limit),
      currentPage: Number(page),
    });
  } catch (error) {
    logError("[StudentController] getAllStudents", error, req);
    res.status(500).json({ success: false, message: "Failed to load students. Please try again." });
  }
};




export const resetStudentIdCounter = async (req, res) => {
  try {
    await Counter.updateOne(
      { id: "studentId" },
      { $set: { seq: 0 } },
      { upsert: true }
    );

    await recordAuditLog({
      req,
      action: "STUDENT_ID_COUNTER_RESET",
      resourceType: "Counter",
      resourceId: "studentId",
      summary: "Reset student ID counter to STU0001",
      success: true,
    });

    res.status(200).json({ message: "Student ID counter has been reset to STU0001" });
  } catch (error) {
    logError("[StudentController] resetStudentIdCounter", error, req);
    res.status(500).json({ error: "Failed to reset ID counter" });
  }
};

export const getMyRegistrations = async (req, res) => {
  try {
    const clerkUserId = req.clerkUserId;
    if (!clerkUserId) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const students = await Student.find({ clerkUserId }).sort({ createdAt: -1 }).lean();

    res.status(200).json({
      success: true,
      data: students
    });
  } catch (error) {
    logError("[StudentController] getMyRegistrations", error, req);
    res.status(500).json({ success: false, message: "Failed to load your registrations." });
  }
};