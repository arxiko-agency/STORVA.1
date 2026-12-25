// Creates the MongoDB root user (admin) and the least-privilege application user. Safe to re-run.
// Runs automatically on an EMPTY data volume. For an existing volume see README.md.
const { MONGO_INITDB_ROOT_USERNAME: rootUser, MONGO_INITDB_ROOT_PASSWORD: rootPwd,
  MONGO_APP_USERNAME: appUser, MONGO_APP_PASSWORD: appPwd, MONGO_INITDB_DATABASE: dbName } = process.env;

if (!rootUser || !rootPwd || !appUser || !appPwd || !dbName) throw new Error('MongoDB user variables are missing');
// Passwords are placed inside a connection string, so only URL-safe characters are accepted.
for (const value of [appUser, appPwd]) {
  if (!/^[A-Za-z0-9_.~-]+$/.test(value)) throw new Error('MONGO_APP_* may contain only A-Z a-z 0-9 _ . ~ -');
}
if (appPwd.length < 24 || rootPwd.length < 24) throw new Error('MongoDB passwords must be at least 24 characters');
if (appUser === rootUser || appPwd === rootPwd) throw new Error('App and root credentials must differ');

const admin = db.getSiblingDB('admin');
try {
  admin.auth(rootUser, rootPwd);
} catch (e) {
  // No users yet: MongoDB's localhost exception permits creating the first one.
  admin.createUser({ user: rootUser, pwd: rootPwd, roles: [{ role: 'root', db: 'admin' }] });
  admin.auth(rootUser, rootPwd);
}

const appDb = db.getSiblingDB(dbName);
const roles = [{ role: 'readWrite', db: dbName }];
if (appDb.getUser(appUser)) appDb.updateUser(appUser, { pwd: appPwd, roles });
else appDb.createUser({ user: appUser, pwd: appPwd, roles });
print('[storva] MongoDB users are ready');
