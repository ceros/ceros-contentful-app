/** Named timeout tiers. Specs use these, never numeric literals. */

const seconds = (n: number) => n * 1000

export const TIMEOUTS = {
  SHORT: seconds(8),
  MEDIUM: seconds(20),
  LONG: seconds(45),
} as const

export const CONFIG_TIMEOUTS = {
  TEST: seconds(60),
  LIVE_TEST: seconds(120),
  ACTION: seconds(10),
  NAVIGATION: seconds(30),
  GLOBAL: seconds(900),
} as const
