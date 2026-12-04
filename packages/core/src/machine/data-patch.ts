/**
 * Marks what `patchData()` made. A registered symbol, so that two copies of
 * the package (a duplicate install, another realm) agree on it.
 */
export const DATA_PATCH: unique symbol = Symbol.for(
	"@wizardkit/core.dataPatch",
);

/**
 * The fields an `onSubmit` wants to set in the wizard data, as
 * {@link patchData} returns them. Only a value made by `patchData()` is a
 * patch: whatever else a handler returns is ignored.
 */
export interface DataPatch<T> {
	readonly [DATA_PATCH]: Partial<T>;
}

/**
 * Makes the patch an `onSubmit` returns to set fields of the wizard data,
 * typically what its request produced:
 *
 * ```ts
 * .onSubmit(async (data) => {
 *   const order = await api.createOrder(data);
 *   return patchData({ orderId: order.id });
 * })
 * ```
 *
 * See `SubmitHandler` for when the patch is applied. Throws a `TypeError`
 * for anything but an object of fields (`null`, an array, a primitive).
 */
export function patchData<T>(fields: Partial<T>): DataPatch<T> {
	if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
		throw new TypeError("patchData() takes an object with the fields to set");
	}
	return { [DATA_PATCH]: fields };
}

/**
 * What a hook returned, as the fields of a data patch: those of a value made
 * by `patchData()`, `undefined` for everything else. Only `onSubmit` returns
 * a patch; any other return value of a hook is ignored, a plain object
 * included, as every return value was before `onSubmit` could return one.
 */
export function asDataPatch<T>(returned: unknown): Partial<T> | undefined {
	if (typeof returned !== "object" || returned === null) {
		return undefined;
	}
	const fields = (returned as Partial<DataPatch<T>>)[DATA_PATCH];
	return typeof fields === "object" && fields !== null ? fields : undefined;
}

/**
 * The patches two parts of a composed hook returned, as one: the fields of
 * the later part win. `undefined` when neither returned a patch.
 */
export function mergeDataPatches<T>(
	first: Partial<T> | undefined,
	second: Partial<T> | undefined,
): Partial<T> | undefined {
	if (first === undefined || second === undefined) {
		return first ?? second;
	}
	return { ...first, ...second };
}
