import { env } from '../../src/config/env';

/** Database tests write and delete records, so they only run against a `*_test` database. */
const name = new URL(env.MONGODB_URI.replace(/^(mongodb(\+srv)?:\/\/[^/]*?),[^/]*/, '$1')).pathname.slice(1);
if (!name.endsWith('_test')) {
  throw new Error(`Refusing to run database tests on "${name}": MONGODB_URI database must end in _test`);
}
