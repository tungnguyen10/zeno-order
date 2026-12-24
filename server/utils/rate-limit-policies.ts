export const RATE_POLICIES = {
  checkout: { limit: 40, windowSec: 600 }, // per store + IP, anti-bot only (café Wi-Fi shares one IP); idempotent replays exempt
  tracking: { limit: 40, windowSec: 60 }, // per capability; separate high IP ceiling
  trackingIp: { limit: 2000, windowSec: 60 },
  menu: { limit: 120, windowSec: 60 }, // permits 30 simultaneous guests on café Wi-Fi
  guestCancel: { limit: 5, windowSec: 600 }, // per order; guest self-cancel / "Sửa đơn"
  tableRequest: { limit: 8, windowSec: 600 }, // per order; "Gọi nhân viên" / "Thanh toán" from a table, so staff phones are not spammed
  callNumber: { limit: 10, windowSec: 600 }, // per order; "Gọi lại số" on the call screen, so the speaker is not spammed
  display: { limit: 60, windowSec: 60 }, // per TV link + IP; a TV polls every 5 s (12/min) plus its menu, room for a reload storm
  displayIp: { limit: 600, windowSec: 60 }, // per IP across links, so guessing links from one network stays slow
  webhook: { limit: 600, windowSec: 60 },
  webhookFailure: { limit: 20, windowSec: 600 },
} as const
