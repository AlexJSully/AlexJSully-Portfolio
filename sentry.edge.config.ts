// This file configures the initialization of Sentry for edge features (middleware, edge routes, and so on).
// It runs whenever one of the edge features is loaded, with the options in src/configs/sentry.ts.
// Note that this config is unrelated to the Vercel Edge Runtime and is also required when running locally.
// https://docs.sentry.io/platforms/javascript/guides/nextjs/
import { SENTRY_SERVER_OPTIONS } from '@configs/sentry';
import * as Sentry from '@sentry/nextjs';

Sentry.init(SENTRY_SERVER_OPTIONS);
