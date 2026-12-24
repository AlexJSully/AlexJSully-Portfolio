/**
 * Returns the address that resolves a Digital Object Identifier (DOI) to its publication's page.
 * @param doi The DOI, such as `10.1111/tpj.14468`
 * @returns The `https://doi.org/` URL
 */
export function doiUrl(doi: string): string {
	return `https://doi.org/${doi}`;
}
