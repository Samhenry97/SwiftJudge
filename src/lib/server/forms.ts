/** Reading form fields. */
export const field = (form: FormData, key: string, max = 1000) => {
	const v = form.get(key);
	return typeof v === 'string' ? v.slice(0, max) : '';
};
