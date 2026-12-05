// 功能開關：未完成的功能一律關閉並隱藏入口，不顯示無法完成的正式 CTA。
export const FEATURES = Object.freeze({
  LIFE_DASHBOARD_ENABLED: true,
  GUEST_CONVERSION_ENABLED: true,
  TIMELINE_ENABLED: true,
  // Phase 2 之後：照片／收據上傳（R2）、AI 日記、推播
  MEDIA_UPLOAD_ENABLED: false,
  AI_DIARY_ENABLED: false,
  PUSH_NOTIFICATION_ENABLED: false,
})
