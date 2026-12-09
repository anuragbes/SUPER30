
import mongoose from "mongoose";
import Counter from "./counter.models.js";

import {
    CLASS_MOVING_VALUES,
    SENIOR_CLASS_MOVING_VALUES,
    STREAM_VALUES,
} from "../constants/registrationMode.js";

function toTitleCase(str) {
    if (!str) return str;

    return str
        .toLowerCase()
        .split(" ")
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(" ");
}

const studentSchema = new mongoose.Schema({
    studentId: {
        type: String,
        unique: true,
    },

    studentName: {
        type: String,
        required: true,
        trim: true,
    },

    gender: {
        type: String,
        enum: ["Male", "Female", "Other"],
        required: true,
    },

    classMoving: {
        type: String,
        enum: CLASS_MOVING_VALUES,
        required: true,
    },

    dateOfBirth: {
        type: Date,
    },

    stream: {
        type: String,
        enum: [...STREAM_VALUES, null],
        default: null,
        required: function () {
            return SENIOR_CLASS_MOVING_VALUES.includes(this.classMoving);
        },
        validate: {
            validator: function (value) {
                // Junior transitions must not have a stream.
                if (!SENIOR_CLASS_MOVING_VALUES.includes(this.classMoving)) {
                    return value == null || value === "";
                }

                // Senior transitions must have PCM or PCB.
                return STREAM_VALUES.includes(value);
            },
            message: "Stream must be PCM or PCB for senior transitions and must be empty for junior transitions.",
        },
    },

    target: {
        type: String,
        enum: [
            "JEE",
            "NEET",
            "CBSE Board",
            "JEE Mains/ Advanced / Olympiads",
            "CBSE - Board",
        ],
        required: true,
    },

    fatherName: {
        type: String,
        required: true,
        trim: true,
    },

    motherName: {
        type: String,
        required: true,
        trim: true,
    },

    email: {
        type: String,
        required: true,
        match: /.+\@.+\..+/,
    },

    permanentAddress: {
        type: String,
        maxlength: 110,
        required: true,
    },

    presentAddress: {
        type: String,
        maxlength: 110,
        required: true,
    },

    parentMobile: {
        type: String,
        required: true,
        match: /^[0-9]{10}$/,
    },

    studentMobile: {
        type: String,
        match: /^[0-9]{10}$/,
    },

    whatsappMobile: {
        type: String,
        match: /^[0-9]{10}$/,
    },

    previousSchool: {
        type: String,
        required: true,
    },

    previousResultPercentage: {
        type: Number,
        min: 0,
        max: 100,
        required: true,
    },

    testCentre: {
        type: String,
        required: true,
    },

    studyCentre: {
        type: String,
        default: null,
    },

    scholarshipOffered: {
        type: Boolean,
        default: false,
    },

    scholarshipDetails: {
        type: String,
        required: function () {
            return this.scholarshipOffered === true;
        },
    },

    passportPhotoURL: {
        type: String,
        required: true,
    },

    identityPhotoURL: {
        type: String,
        required: true,
    },

    rollNo: {
        type: Number,
        default: null,
    },

    admitCardGenerated: {
        type: Boolean,
        default: false,
    },

    admitCardSent: {
        type: Boolean,
        default: false,
    },

    admitCardProvider: {
        type: String,
        enum: ["brevo", "resend", null],
        default: null,
    },

    admitCardSentAt: {
        type: Date,
        default: null,
    },

    submittedAt: {
        type: Date,
        default: Date.now,
    },

    clerkUserId: {
        type: String,
        required: true,
        index: true,
    },

}, { timestamps: true });


// Indexes for student filtering and admin dashboard queries.
studentSchema.index({ stream: 1, classMoving: 1, target: 1 });

studentSchema.index({ admitCardGenerated: 1, admitCardSent: 1 });


// Prevent duplicate registrations with the same student name,
// father name and date of birth.
studentSchema.index(
    { studentName: 1, fatherName: 1, dateOfBirth: 1 },
    {
        unique: true,
        partialFilterExpression: {
            studentName: { $exists: true },
            fatherName: { $exists: true },
            dateOfBirth: { $exists: true },
        },
    }
);


// Convert selected text fields to title case before saving.
studentSchema.pre("save", function (next) {
    const fieldsToTitleCase = [
        "studentName",
        "fatherName",
        "motherName",
        "permanentAddress",
        "presentAddress",
        "previousSchool",
        "scholarshipDetails",
    ];

    fieldsToTitleCase.forEach(field => {
        if (this[field]) {
            this[field] = toTitleCase(this[field]);
        }
    });

    next();
});


// Generate the next unique student ID atomically.
export const generateNextStudentId = async () => {
    const counter = await Counter.findOneAndUpdate(
        { id: "studentId" },
        { $inc: { seq: 1 } },
        { new: true, upsert: true }
    );

    return "STU" + counter.seq.toString().padStart(4, "0");
};


// Automatically generate student ID before saving a new student.
studentSchema.pre("save", async function (next) {
    if (this.isNew) {
        try {
            this.studentId = await generateNextStudentId();
        } catch (error) {
            return next(error);
        }
    }

    next();
});


const Student = mongoose.model("Student", studentSchema);

export default Student;
