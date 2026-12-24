import { SKY_ID } from '@constants/routes';

/** Public path of the image every other image is swapped for by the easter egg. */
export const aaaahhhhImage = '/images/aaaahhhh/aaaahhhh.webp';

/** Replaces all images and background images on the page with the AAAAHHHH image. */
export function imageAAAAHHHH(): void {
	const docs = document.querySelectorAll<HTMLElement>('div[style]');
	for (const doc of docs) {
		if (doc.style.backgroundImage) {
			doc.style.backgroundImage = `url(${aaaahhhhImage})`;
		}
	}

	const imgs = document.getElementsByTagName('img');
	for (const img of imgs) {
		if (img.src) {
			img.src = aaaahhhhImage;
		}

		if (img.srcset) {
			img.srcset = aaaahhhhImage;
		}
	}

	// The starry background paints via CSS rather than an <img>, so it needs handling separately.
	const skyElement = document.getElementById(SKY_ID);
	if (skyElement) {
		skyElement.style.backgroundImage = `url(${aaaahhhhImage})`;
		skyElement.style.backgroundRepeat = 'no-repeat';
		skyElement.style.backgroundSize = 'cover';
	}
}

/**
 * Converts string characters to A or H based on position.
 * First half of characters become 'A', second half become 'H'.
 * Preserves spaces and capitalization.
 * @param text - The input string to transform
 * @returns Transformed string with A/H characters
 */
export function convertAAAAHH(text: string): string {
	return text
		.split('')
		.map((character, index) => {
			if (character === ' ') {
				return character;
			}

			const letter = index < text.length / 2 ? 'a' : 'h';

			return character === character.toUpperCase() ? letter.toUpperCase() : letter;
		})
		.join('');
}

/**
 * Transforms all text elements on the page to AAAAHHHH format.
 *
 * Rewrites only the direct `#text` children of each element, so nested markup is reached through
 * its own entry in the tag list rather than through its parent.
 */
export function textAAAAHHHH(): void {
	for (const element of document.querySelectorAll('span, p, h1, h2, h3, button')) {
		for (const node of element.childNodes) {
			if (node instanceof Text) {
				node.data = convertAAAAHH(node.data);
			}
		}
	}
}

/**
 * Transforms entire page into AAAAHHHH format by calling image and text transformations.
 *
 * Mutates the live document and cannot be undone short of a reload, and touches `document` directly,
 * so it runs only on the client.
 */
export function aaaahhhh(): void {
	imageAAAAHHHH();
	textAAAAHHHH();

	document.title = "Alexander Sullivan's AAAAHHHHH";
}
