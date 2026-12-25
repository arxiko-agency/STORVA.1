// Healthy only if the APPLICATION user can authenticate and read its database.
// Connects over the service name, which the temporary first-run server does not listen on.
const conn = new Mongo('mongodb://mongodb:27017/?directConnection=true');
const appDb = conn.getDB(process.env.MONGO_INITDB_DATABASE);
appDb.auth(process.env.MONGO_APP_USERNAME, process.env.MONGO_APP_PASSWORD);
appDb.getCollectionNames();
