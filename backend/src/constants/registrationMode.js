
// Single source of truth for registration class transitions
// and stream requirements.

export const SENIOR_CLASS_MOVING_VALUES = [
  "10th to 11th",
  "11th to 12th",
];

export const JUNIOR_CLASS_MOVING_VALUES = [
  "7th to 8th",
  "8th to 9th",
  "9th to 10th",
];

export const CLASS_MOVING_VALUES = [
  ...JUNIOR_CLASS_MOVING_VALUES,
  ...SENIOR_CLASS_MOVING_VALUES,
];

export const STREAM_VALUES = ["PCM", "PCB"];

// Roll number starting values.
// These are the first roll numbers assigned, not the previous numbers.
export const ROLL_NUMBER_STARTS = {
  PCM: 4001,
  PCB: 6001,
  "7th to 8th": 8001,
  "8th to 9th": 9001,
  "9th to 10th": 10001,
};

// Returns true if the selected transition requires a stream.
export const requiresStream = (classMoving) => {
  return SENIOR_CLASS_MOVING_VALUES.includes(classMoving);
};

// Returns the registration group used for roll number generation.
// Both senior transitions share their respective stream sequence.
export const getRollNumberGroup = (classMoving, stream) => {
  if (SENIOR_CLASS_MOVING_VALUES.includes(classMoving)) {
    if (!STREAM_VALUES.includes(stream)) return null;
    return stream;
  }

  if (JUNIOR_CLASS_MOVING_VALUES.includes(classMoving)) {
    return classMoving;
  }

  return null;
};

// Returns the first roll number for a registration group.
export const getRollNumberStart = (group) => {
  return ROLL_NUMBER_STARTS[group] ?? null;
};

// Validates the class transition and stream combination.
export const isValidRegistration = (classMoving, stream) => {
  if (!CLASS_MOVING_VALUES.includes(classMoving)) {
    return false;
  }

  if (requiresStream(classMoving)) {
    return STREAM_VALUES.includes(stream);
  }

  return !stream;
};

// Retained for compatibility with existing controller references.
// Returns "junior", "senior", or null.
export const getSubmissionMode = (classMoving) => {
  if (SENIOR_CLASS_MOVING_VALUES.includes(classMoving)) {
    return "senior";
  }

  if (JUNIOR_CLASS_MOVING_VALUES.includes(classMoving)) {
    return "junior";
  }

  return null;
};
