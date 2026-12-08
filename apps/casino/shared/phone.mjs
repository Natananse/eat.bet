export const phoneEntryError =
	"Enter a 9-digit phone number, such as 912 345 678. A leading 0 is optional.";

export function normalizePhone(input) {
	if (typeof input !== "string" || input.length > 32) return null;
	const digits = input.replace(/[\s().-]/g, "");
	const national = /^0?([1-9]\d{8})$/.exec(digits);
	if (national) return `+251${national[1]}`;
	return /^\+[1-9]\d{6,14}$/.test(digits) ? digits : null;
}
