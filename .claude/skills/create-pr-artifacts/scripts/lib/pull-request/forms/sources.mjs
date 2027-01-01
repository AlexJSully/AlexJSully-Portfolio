// The sources that prove what the texts say, and the checks of what the data says about each.
import { RUN } from '../../core/text/markers.mjs';

/** How the names of the sources start that the scripts add. */
const OWN_STARTS = /^(?:gh|skill)-/i;

/** The most characters of a quote, the fewest, and the most lines of one from code. */
export const QUOTE = { max: 400, min: 5, lines: 5 };

/** Where words of a person are quoted from. */
const SAID_IN = ['description', 'title', 'issue', 'commits'];

/** The most files in which words may stand that are found in no other. */
const MAX_EXCEPT = 5;

/** A name that a mark can hold. */
const ID = /^[a-z][a-z0-9-]*$/i;

/** The fewest characters of a quote from documentation, which has to say something by itself. */
const LEAST_FROM_DOCS = 20;

/** A whole address, without what a site is sent beside its path. */
const PAGE = /^https:\/\/[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}(?:\/[^\s?#]*)?(?:#[^\s?#]+)?$/i;

/** The fields of each kind of source, by the first one that only this kind has. */
const FIELDS = {
	docs: ['docs', 'quote'],
	quote: ['file', 'side', 'quote'],
	says: ['says', 'from'],
	absent: ['absent', 'except'],
	link: ['link', 'name'],
};

/**
 * Returns the kind of a source, which is the name of the field that only this kind has.
 *
 * @param {Record<string, unknown> | null | undefined} source The source.
 * @returns {'docs' | 'quote' | 'says' | 'absent' | 'link' | undefined} The kind, or `undefined` for none of them.
 */
export const kindOfSource = (source) => Object.keys(FIELDS).find((field) => source?.[field] !== undefined);

/** Checks the fields that each kind has beside the one that names it. */
const CHECKS = {
	docs(check, { docs, quote }, path) {
		if (check.text(docs, `${path}.docs`, 300) && !PAGE.test(docs)) {
			check.add(`${path}.docs`, 'must be a whole address that starts with https:// and has no question mark');
		}

		if (check.text(quote, `${path}.quote`, QUOTE.max) && quote.trim().length < LEAST_FROM_DOCS) {
			check.add(
				`${path}.quote`,
				`needs ${LEAST_FROM_DOCS} characters or more, so that it says something by itself`,
			);
		}
	},
	quote(check, { file, side, quote }, path) {
		check.text(file, `${path}.file`, 400);

		if (![undefined, 'base', 'head'].includes(side)) {
			check.add(`${path}.side`, 'must be base for the code before the change, or be left out');
		}

		if (check.text(quote, `${path}.quote`, QUOTE.max) && quote.trim().length < QUOTE.min) {
			check.add(`${path}.quote`, `needs ${QUOTE.min} characters or more, so that it stands for one place`);
		}
	},
	says(check, { says, from }, path) {
		if (check.text(says, `${path}.says`, QUOTE.max) && says.trim().length < QUOTE.min) {
			check.add(`${path}.says`, `needs ${QUOTE.min} characters or more, so that it says something by itself`);
		}

		if (!SAID_IN.includes(from)) {
			check.add(`${path}.from`, `must be one of ${SAID_IN.join(', ')}`);
		}
	},
	absent(check, { absent, except = [] }, path) {
		if (check.text(absent, `${path}.absent`, 100) && /[\r\n]/.test(absent)) {
			check.add(`${path}.absent`, 'must be on one line');
		}

		check
			.list(except, `${path}.except`, 0, MAX_EXCEPT)
			.forEach((file, index) => check.text(file, `${path}.except[${index}]`, 400));
	},
	link(check, { link, name }, path) {
		check.prose(name, `${path}.name`, 60);

		if (check.text(link, `${path}.link`, 300) && !/^https:\/\/[^\s/]+\.[^\s/]+(?:\/\S*)?$/.test(link)) {
			check.add(`${path}.link`, 'must be a whole address that starts with https://');
		}
	},
};

/** What to fill in, what the form does not show, and how it is checked. */
export const sources = {
	form: {
		retry: { file: '', side: 'head', quote: '' },
		why: { says: '', from: 'description' },
		unused: { absent: '', except: [''] },
		manual: { docs: 'https://', quote: '' },
		site: { link: 'https://', name: '' },
	},
	rules: [
		'Every text that states a fact names its proof, because a reader has to be able to check it. Put a mark such as [^retry] after each sentence, or after several that one source proves, and describe that source once under its name in `sources`. A page shows a small number there. Titles, labels and the text in boxes carry no mark. A text that its own rule places beside code, a command or other data that is shown with it, needs none for what that holds. State only what the source says: where nothing proves a sentence, leave the sentence out.',
		`A source is one of five. \`quote\` holds up to ${QUOTE.lines} whole or partial lines of a \`file\` and ${QUOTE.max} characters, copied exactly, that stand there only once; \`side\` is base for the code before the change. \`says\` holds the exact words of a person, \`from\` ${SAID_IN.join(', ')}, and the page says that the author claims it. Use it for reasons and never for what code does. \`absent\` holds words that no file of the head commit has, other than those in \`except\`, for a sentence such as "nothing else calls it"; the script searches both commits. \`docs\` is the address of a page of official documentation, such as a standard or the manual of a tool, with a \`quote\` copied exactly from it. Use it for what a language, a tool or a general idea does, and never for what this project does. The script reads that page once, sends it nothing but its address, and refuses words that it does not hold. It takes the page from the site of the one who makes the thing, or from below an address that the project or a package it installs already names. \`link\` is an address with a \`name\`. It can stand only beside another source, and only when the project or a package it installs already names that address.`,
		'[^run] needs no entry. It stands for what the scripts record for that page, in an artifact that runs code. Write such a sentence before anything ran only when you know the result from the code, and correct it when the audit shows another one.',
		'Write a name of code, a path or a value in `backticks`. The script refuses one that neither its source nor the project has. An issue is written as #123, which becomes a link. No other address stands in a text.',
	],
	/** Checks the filled-in sources, without looking for what they quote. */
	check(check, data, path) {
		if (!data || typeof data !== 'object' || Array.isArray(data)) {
			check.add(path, 'must be an object with a source for each name');

			return;
		}

		for (const [id, source] of Object.entries(data)) {
			const at = `${path}.${id}`;
			const kind = kindOfSource(source);

			if (!ID.test(id) || id === RUN || OWN_STARTS.test(id)) {
				check.add(
					at,
					'needs another name: letters, digits and hyphens, with a letter first, and neither run nor gh- or skill- at its start',
				);
			}

			if (kind) {
				check.keys(source, at, FIELDS[kind]);
				CHECKS[kind](check, source, at);
			} else {
				check.add(at, 'must have one of `quote`, `says`, `absent`, `docs` or `link`');
			}
		}
	},
};
