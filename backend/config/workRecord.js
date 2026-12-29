// Module 8: the numbers of the work record and of the photos of the work. All of them are PROVISIONAL choices of the
// team; nothing else in the code repeats a number.
export const WORK_RECORD = Object.freeze({
  // photos (services/record/photoRules.js)
  PHOTOS_PER_STAGE: 3, // per person and stage
  AFTER_DAYS: 3, // "after" photos until this many days after completion
  DELETE_WITHIN_MINUTES: 60, // the uploader may delete a photo within this time also after "Work done"
  KEEP_DAYS: 180, // photos are deleted this many days after the booking closed
  SPACE_MB: 300, // all kept work photos together (the free database plan has 512 MB for everything)
  PHOTO_MAX_SIDE_PX: 1280,
  PHOTO_WEBP_QUALITY: 70,
  REPORT_NOTE_MAX: 500,
  // the daily job (controllers/cronController.js)
  EXPIRE_PER_DAY: 100,
  CHECK_BUDGET_MS: 5000,
  CHECKS_KEPT: 30,
  // the check of many bookings
  CHECK_PAGE: 50,
  PROBLEMS_KEPT: 50, // bookings with a problem that one stored daily check lists
});

export const PHOTO_STAGES = Object.freeze(['before', 'after']);
export const PHOTO_STATUSES = Object.freeze(['kept', 'removed', 'expired']);
export const PHOTO_REPORT_REASONS = Object.freeze(['person_visible', 'private_place', 'not_this_work', 'other']);
// why a photo is gone: deleted by the person who added it, removed by an admin after a report (its reason), or its time is over
export const PHOTO_REMOVE_REASONS = Object.freeze(['own', ...PHOTO_REPORT_REASONS, 'time_over']);
