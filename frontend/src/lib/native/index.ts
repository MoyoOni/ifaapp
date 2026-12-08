/**
 * The native capability layer (audit §9). React code imports device features
 * from here only — never from a Capacitor plugin (enforced by ESLint).
 * Every function has a website behaviour (fallback or 'unsupported').
 */
export { isNativeApp, currentPlatform, apiPlatform } from './platform';
export type { NativePlatform } from './platform';
export type { PermissionOutcome, CapabilityResult } from './types';
export { tapHaptic, initNativeShell, setBackHandler } from './shell';
export * as permissions from './permissions';
export { parseAppLink, emitAppLink, onAppLink, initDeepLinks, webUrlFor, APP_URL_SCHEME } from './links';
export type { AppLink } from './links';
export { shareContent } from './share';
export { takePhoto, pickPhoto, reencodeWithoutMetadata, ImageProcessingError, IMAGE_PROCESSING_FAILED } from './media';
export type { PickedImage } from './media';
export { addToCalendar, buildIcs } from './calendar';
export { publishWidgetSnapshot, assertWidgetSafe } from './widgets';
export type { WidgetSnapshot } from './widgets';
export { files, location, biometrics } from './unsupported-capabilities';
export { scheduleEventReminder, cancelEventReminder, scheduledReminderIds, reminderId, reconcileEventReminders, reminderPermission, cancelAllEventReminders, keepOnlyRemindersOf, REMINDER_LEAD_MS } from './reminders';
export { hasCatchUpCandidates, takeCatchUps, onAppResume } from './event-catch-up';
export type { CatchUp, CatchUpRegistration } from './event-catch-up';
export { startRecording, canRecord, saveDraft, loadDraft, deleteDraft, purgeDrafts, isDraftUsable, DRAFT_MAX_AGE_MS, formatDuration } from './audio';
export type { Recording, RecorderHandle, AudioDraft } from './audio';
export { requestPushNotifications as enableNotifications } from '../firebase-messaging';
