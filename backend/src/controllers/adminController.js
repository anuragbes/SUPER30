import Student from "../models/student.models.js";
import Counter from "../models/counter.models.js";
import Settings from "../models/settings.models.js";
import { updatePCMAndPCB, deleteStudentFromSheet, clearRollNumbersFromSheet, clearRollNumbersFromClassSheet } from "../utils/googleSheets.js";
import { logError, logActivity } from "../utils/logger.js";
import { rejectRequest } from "../utils/rejectRequest.js";
import { recordAuditLog } from "../utils/auditLog.js";
import {
  JUNIOR_CLASS_MOVING_VALUES,
  SENIOR_CLASS_MOVING_VALUES,
  ROLL_NUMBER_STARTS,
  STREAM_VALUES,
} from "../constants/registrationMode.js";

export const generateRollNumbers = async (req, res) => {
  try {
    const order = req.body.order || "alphabetical";

    if (!["alphabetical", "random"].includes(order)) {
      return rejectRequest(
        req,
        res,
        400,
        "invalid_order",
        "Order must be alphabetical or random."
      );
    }

    const noRollQuery = {
      $or: [
        { rollNo: null },
        { rollNo: "" },
        { rollNo: { $exists: false } },
      ],
    };

    const fetchStudents = async (filter) => {
      const query = { ...filter, ...noRollQuery };

      if (order === "random") {
        const total = await Student.countDocuments(query);
        if (!total) return [];

        return Student.aggregate([
          { $match: query },
          { $sample: { size: total } },
        ]);
      }

      return Student.find(query).sort({ studentName: 1 }).lean();
    };

    const bulkOps = [];
    const assigned = {};

    // Junior transitions: each has an independent sequence.
    for (const classMoving of JUNIOR_CLASS_MOVING_VALUES) {
      const students = await fetchStudents({
        classMoving,
        stream: null,
      });

      assigned[classMoving] = students.length;

      if (!students.length) continue;

      const counterId = {
        "7th to 8th": "class7To8Roll",
        "8th to 9th": "class8To9Roll",
        "9th to 10th": "class9To10Roll",
      }[classMoving];

      const counter = await Counter.findOneAndUpdate(
        { id: counterId },
        { $inc: { seq: students.length } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );

      let nextRollNo =
        ROLL_NUMBER_STARTS[classMoving] +
        counter.seq -
        students.length;

      for (const student of students) {
        bulkOps.push({
          updateOne: {
            filter: { _id: student._id, ...noRollQuery },
            update: { $set: { rollNo: nextRollNo++ } },
          },
        });
      }
    }

    // Senior transitions: both transitions share one sequence per stream.
    for (const stream of STREAM_VALUES) {
      const students = await fetchStudents({
        classMoving: { $in: SENIOR_CLASS_MOVING_VALUES },
        stream,
      });

      assigned[stream] = students.length;

      if (!students.length) continue;

      const counter = await Counter.findOneAndUpdate(
        { id: stream === "PCM" ? "pcmRoll" : "pcbRoll" },
        { $inc: { seq: students.length } },
        { new: true, upsert: true, setDefaultsOnInsert: true }
      );

      let nextRollNo =
        ROLL_NUMBER_STARTS[stream] +
        counter.seq -
        students.length;

      for (const student of students) {
        bulkOps.push({
          updateOne: {
            filter: { _id: student._id, ...noRollQuery },
            update: { $set: { rollNo: nextRollNo++ } },
          },
        });
      }
    }

    let modifiedCount = 0;

    if (bulkOps.length) {
      const result = await Student.bulkWrite(bulkOps);
      modifiedCount = result.modifiedCount || 0;
    }

    // Synchronize assigned roll numbers with Google Sheets.
    await updatePCMAndPCB();

    logActivity(
      "RollNumbersGenerated",
      { order, assigned, modifiedCount },
      req
    );

    await recordAuditLog({
      req,
      action: "ROLL_NUMBERS_GENERATED",
      resourceType: "Student",
      summary: `Generated roll numbers (order: ${order})`,
      success: true,
      metadata: { order, assigned, modifiedCount },
    });

    return res.json({
      success: true,
      message: "Roll numbers generated successfully.",
      assigned,
      modifiedCount,
    });
  } catch (error) {
    logError("[AdminController] generateRollNumbers", error, req);
    return res.status(500).json({
      error: "Failed to generate roll numbers",
    });
  }
};


// delete all students from database
export const deleteAllStudents = async (req, res) => {
  try {
    const { deletedCount } = await Student.deleteMany({}); // deletes all student records
    await Counter.findOneAndUpdate(
      { id: "studentId" },
      { seq: 0 }, // reset student ID counter
      { new: true }
    );

    // Reset roll number counters
    const counterIds = [
      "pcmRoll",
      "pcbRoll",
      "class7To8Roll",
      "class8To9Roll",
      "class9To10Roll",
    ];

    await Promise.all(
      counterIds.map((id) =>
        Counter.findOneAndUpdate(
          { id },
          { $set: { seq: 0 } },
          { upsert: true, new: true }
        )
      )
    );

    logActivity("DatabaseCleared", {}, req);
    await recordAuditLog({
      req,
      action: "DATABASE_CLEARED",
      resourceType: "Student",
      summary: `Deleted all students (${deletedCount} record(s)) and reset all counters`,
      success: true,
      metadata: { deletedCount },
    });

    return res.json({ message: "All student data cleared successfully" });
  } catch (error) {
    logError("[AdminController] deleteAllStudents", error, req);
    res.status(500).json({ error: "An unexpected error occurred while clearing student data." });
  }
};


// dashboard stats
export const getDashboardStats = async (req, res) => {
  try {
    const groupBy = async (field) => {
      const data = await Student.aggregate([
        { $group: { _id: `$${field}`, count: { $sum: 1 } } },
      ]);
      return data.map((d) => ({ name: d._id || "N/A", count: d.count }));
    };

    const [gender, stream, target, classMoving, testCentre, studyCentre, scholarship] = await Promise.all([
      groupBy("gender"),
      groupBy("stream"),
      groupBy("target"),
      groupBy("classMoving"),
      groupBy("testCentre"),
      groupBy("studyCentre"),
      groupBy("scholarshipOffered"),
    ]);

    const stats = { gender, stream, target, classMoving, testCentre, studyCentre, scholarship };

    res.status(200).json(stats);
  } catch (error) {
    logError("[AdminController] getDashboardStats", error, req);
    res.status(500).json({ message: "Failed to load dashboard statistics." });
  }
};

export const getSummaryStats = async (req, res) => {
  try {
    const [
      totalStudents,
      pcmCount,
      pcbCount,
      transitionCounts,
      admitCardGenerated,
      admitCardSent,
      sentViaBrevo,
      sentViaResend,
      settings,
    ] = await Promise.all([
      Student.countDocuments(),
      Student.countDocuments({ stream: "PCM" }),
      Student.countDocuments({ stream: "PCB" }),

      Student.aggregate([
        {
          $group: {
            _id: "$classMoving",
            count: { $sum: 1 },
          },
        },
      ]),

      Student.countDocuments({ admitCardGenerated: true }),
      Student.countDocuments({ admitCardSent: true }),
      Student.countDocuments({ admitCardProvider: "brevo" }),
      Student.countDocuments({ admitCardProvider: "resend" }),
      Settings.findOne(),
    ]);

    const classMovingCounts = Object.fromEntries(
      [
        ...JUNIOR_CLASS_MOVING_VALUES,
        ...SENIOR_CLASS_MOVING_VALUES,
      ].map((value) => [value, 0])
    );

    transitionCounts.forEach(({ _id, count }) => {
      if (_id in classMovingCounts) {
        classMovingCounts[_id] = count;
      }
    });

    const today = new Date().toISOString().split("T")[0];

    const brevoUsed =
      settings?.brevo?.date === today
        ? settings.brevo.count || 0
        : 0;

    let resendUsed = settings?.resend?.count || 0;

    if (settings?.resend?.windowStart) {
      const windowStartTime = new Date(
        settings.resend.windowStart
      ).getTime();

      if (Date.now() - windowStartTime >= 24 * 60 * 60 * 1000) {
        resendUsed = 0;
      }
    }

    return res.status(200).json({
      totalStudents,
      pcmCount,
      pcbCount,
      classMovingCounts,
      admitCardGenerated,
      admitCardSent,
      sentViaBrevo,
      sentViaResend,
      activeProvider: "brevo",

      brevo: {
        used: brevoUsed,
        limit: 300,
        remaining: 300 - brevoUsed,
        resetType: "daily",
        nextReset: new Date(
          new Date().setUTCHours(24, 0, 0, 0)
        ).toISOString(),
      },

      resend: {
        used: resendUsed,
        limit: 100,
        remaining: 100 - resendUsed,
        resetType: "rolling_24h",
        windowStart: settings?.resend?.windowStart || null,
        nextReset: settings?.resend?.windowStart
          ? new Date(
              new Date(settings.resend.windowStart).getTime() +
                86400000
            ).toISOString()
          : null,
      },
    });
  } catch (error) {
    logError("[AdminController] getSummaryStats", error, req);
    return res.status(500).json({
      message: "Failed to load summary statistics.",
    });
  }
};




// Get current exam date
export const getExamSettings = async (req, res) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = await Settings.create({
        examDate: "",
        lastDateToRegister: "",
        resultDate: "",
        registrationOpen: true
      });
    }
    res.status(200).json(settings);
  } catch (error) {
    logError("[AdminController] getExamSettings", error, req);
    res.status(500).json({ message: "Failed to load exam settings." });
  }
};


// Update exam date
export const updateExamSettings = async (req, res) => {
  try {
    const { examDate, lastDateToRegister, resultDate, registrationOpen } = req.body;

    // Find existing settings first
    let settings = await Settings.findOne();

    // Build update object with only provided fields
    const updateData = {};
    if (examDate !== undefined) updateData.examDate = examDate;
    if (lastDateToRegister !== undefined) updateData.lastDateToRegister = lastDateToRegister;
    if (resultDate !== undefined) updateData.resultDate = resultDate;
    if (registrationOpen !== undefined) updateData.registrationOpen = registrationOpen;

    const updated = await Settings.findOneAndUpdate(
      {},
      { $set: updateData, $setOnInsert: { singleton: true } },
      { new: true, upsert: true }
    );

    logActivity("ExamSettingsUpdated", { updatedFields: Object.keys(updateData) }, req);

    const changedFields = Object.keys(updateData);
    const before = {};
    const after = {};
    for (const field of changedFields) {
      before[field] = settings?.[field] ?? null;
      after[field] = updateData[field];
    }
    await recordAuditLog({
      req,
      action: "EXAM_SETTINGS_UPDATED",
      resourceType: "Settings",
      resourceId: updated._id,
      summary: `Updated exam settings (${changedFields.join(", ") || "no fields"})`,
      success: true,
      metadata: { before, after },
    });

    res.status(200).json({
      success: true,
      message: "Exam settings updated successfully",
      settings: updated,
    });
  } catch (error) {
    logError("[AdminController] updateExamSettings", error, req);
    res.status(500).json({ message: "Failed to update exam settings." });
  }
};


// =============================
// DELETE SINGLE STUDENT
// =============================
export const deleteStudent = async (req, res) => {
  const { studentId } = req.params;

  try {
    // Delete from DB
    const student = await Student.findOneAndDelete({ studentId }).lean();

    if (!student) {
      return rejectRequest(req, res, 404, "student_not_found", "Student not found");
    }

    // Delete from correct Google Sheet tab
    await deleteStudentFromSheet(studentId, student.stream, student.classMoving);

    logActivity("StudentDeleted", { studentId }, req);
    await recordAuditLog({
      req,
      action: "STUDENT_DELETED",
      resourceType: "Student",
      resourceId: studentId,
      summary: `Deleted student ${studentId}`,
      success: true,
      metadata: { studentId, stream: student.stream, classMoving: student.classMoving },
    });

    return res.json({
      success: true,
      message: "Student deleted from database & Google Sheet",
    });

  } catch (error) {
    logError("[AdminController] deleteStudent", error, req);
    res.status(500).json({
      success: false,
      message: "An unexpected error occurred while deleting the student.",
    });
  }
};


// REMOVE ROLL NUMBERS FOR A STREAM OR CLASS
// =============================
export const removeRollNumbers = async (req, res) => {
  try {
    const { stream, classGroup } = req.body;

    // Clear roll numbers for one junior transition.
    if (classGroup) {
      if (!JUNIOR_CLASS_MOVING_VALUES.includes(classGroup)) {
        return rejectRequest(
          req,
          res,
          400,
          "invalid_class_group",
          "A valid class transition is required."
        );
      }

      const counterMap = {
        "7th to 8th": "class7To8Roll",
        "8th to 9th": "class8To9Roll",
        "9th to 10th": "class9To10Roll",
      };

      const result = await Student.updateMany(
        { classMoving: classGroup },
        { $unset: { rollNo: "" } }
      );

      await Counter.findOneAndUpdate(
        { id: counterMap[classGroup] },
        { $set: { seq: 0 } },
        { upsert: true, new: true }
      );

      await clearRollNumbersFromClassSheet(classGroup);

      logActivity(
        "RollNumbersCleared",
        { classGroup, count: result.modifiedCount },
        req
      );

      await recordAuditLog({
        req,
        action: "ROLL_NUMBERS_CLEARED",
        resourceType: "Student",
        summary: `Cleared roll numbers for ${classGroup}`,
        success: true,
        metadata: {
          classGroup,
          count: result.modifiedCount,
        },
      });

      return res.json({
        success: true,
        message: `Roll numbers removed for ${classGroup}.`,
        updated: result.modifiedCount,
      });
    }

    // Clear roll numbers for a senior stream.
    if (!STREAM_VALUES.includes(stream)) {
      return rejectRequest(
        req,
        res,
        400,
        "invalid_stream",
        "A valid stream (PCM or PCB) is required."
      );
    }

    const result = await Student.updateMany(
      {
        classMoving: { $in: SENIOR_CLASS_MOVING_VALUES },
        stream,
      },
      { $unset: { rollNo: "" } }
    );

    const counterId = stream === "PCM" ? "pcmRoll" : "pcbRoll";

    await Counter.findOneAndUpdate(
      { id: counterId },
      { $set: { seq: 0 } },
      { upsert: true, new: true }
    );

    await clearRollNumbersFromSheet(stream);

    logActivity(
      "RollNumbersCleared",
      { stream, count: result.modifiedCount },
      req
    );

    await recordAuditLog({
      req,
      action: "ROLL_NUMBERS_CLEARED",
      resourceType: "Student",
      summary: `Cleared roll numbers for ${stream}`,
      success: true,
      metadata: {
        stream,
        count: result.modifiedCount,
      },
    });

    return res.json({
      success: true,
      message: `Roll numbers removed for ${stream}.`,
      updated: result.modifiedCount,
    });
  } catch (error) {
    logError("[AdminController] removeRollNumbers", error, req);

    return res.status(500).json({
      success: false,
      message: "Failed to remove roll numbers. Please try again.",
    });
  }
};
