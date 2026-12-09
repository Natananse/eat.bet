// Existing synchronous round engines can participate in the wallet's outer write transaction.
const writers = new WeakSet();
export function transaction(db, work) {
	if (writers.has(db)) return work();
	db.exec("BEGIN IMMEDIATE");
	writers.add(db);
	try {
		const result = work();
		db.exec("COMMIT");
		return result;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	} finally {
		writers.delete(db);
	}
}
