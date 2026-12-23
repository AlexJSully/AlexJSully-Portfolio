// Holds the made-up secret that the tests hide, which is assembled so that no secret scanner reads it as a leak.

/** A made-up secret that names no service, long enough to count as one when it is assigned in quotes. */
export const FAKE_SECRET = 'a1B2'.repeat(4);
