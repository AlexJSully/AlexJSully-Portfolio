// This file configures the initialization of Sentry on the server.
// It runs when the server starts, with the options in src/configs/sentry.ts.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
import { SENTRY_SERVER_OPTIONS } from '@configs/sentry';
import * as Sentry from '@sentry/nextjs';

Sentry.init(SENTRY_SERVER_OPTIONS);
