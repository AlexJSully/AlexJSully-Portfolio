import profile from '@data/profile';
import socials from '@data/socials';
import { absoluteUrl } from '@util/url/absoluteUrl';

/** Stable `@id` of the Person node, so other nodes can reference it. */
const personId = `${profile.url}#person`;

/** Contact point shared by the Person and the Organization. */
const contactPoint = {
	'@type': 'ContactPoint',
	contactType: 'professional inquiries',
	email: profile.email,
	url: profile.url,
	availableLanguage: 'English',
};

/** Country-only address shared by the Person and the Organization. */
const address = {
	'@type': 'PostalAddress',
	addressCountry: profile.addressCountry,
};

/**
 * Builds one entry of the FAQ page.
 * @param name The question
 * @param text Its answer
 * @returns The question with its accepted answer
 */
function question(name: string, text: string) {
	return { '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } };
}

/** Schema.org JSON-LD graph the root layout renders into every page. */
const structuredData = [
	{
		'@context': 'https://schema.org/',
		'@type': 'Person',
		'@id': personId,
		name: profile.name,
		description: profile.description,
		url: profile.url,
		email: profile.email,
		contactPoint,
		image: 'https://pbs.twimg.com/profile_images/1443997899378069526/p4e_Vx1Z_400x400.jpg',
		sameAs: [profile.url, ...socials.map((social) => social.url), ...Object.values(profile.externalProfiles)],
		jobTitle: profile.jobTitle,
		worksFor: {
			'@type': 'Organization',
			name: profile.employer,
		},
		gender: 'male',
		address,
		alumniOf: profile.alumniOf,
		birthPlace: 'Canada',
		honorificPrefix: 'Mr.',
		honorificSuffix: 'MSc',
	},
	{
		'@context': 'https://schema.org/',
		'@type': 'Organization',
		'@id': `${profile.url}#organization`,
		name: profile.brand,
		description: `${profile.brand} is the personal portfolio and professional brand of ${profile.name}, ${profile.tagline.toLowerCase()}.`,
		url: profile.url,
		email: profile.email,
		logo: absoluteUrl('/icon/apple-touch-icon.png'),
		founder: { '@id': personId },
		contactPoint,
		address,
	},
	{
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		mainEntity: [
			question(
				'What projects have Alexander Sullivan worked on?',
				'Worked as a Software Developer at Verily. Notable previous projects include: Masterpiece X & Masterpiece X - Generate with Masterpiece Studio, Impact Depth - a tool to visualize citation impact of a scientific publication of interest, GAIA - a web app to aggregate and synthesis agricultural biological data into a single location & eFP-Seq Browser - an RNA-Seq data exploration tool that shows read map coverage of a gene along with a coloured eFP image (doi.org/10.1111/tpj.14468)',
			),
			question(
				'What is Alexander Sullivan currently working on?',
				'Worked as a Software Developer at Verily. Additional previous projects include: Masterpiece X & Masterpiece X - Generate with Masterpiece Studio, Impact Depth - a tool to visualize citation impact of a scientific publication of interest, and improving accessibility and performance of GAIA & the eFP-Seq Browser',
			),
			question(
				'How do I contact Alexander Sullivan?',
				'Easiest way is through my twitter @AlexJSully but you can also reach out to me on LinkedIn.',
			),
			question(
				'What is the current employment status of Alexander Sullivan?',
				`Currently working with ${profile.employer} as a ${profile.jobTitle}.`,
			),
			question('Is Alexander Sullivan currently looking for a new job?', 'Not currently looking for a new job.'),
			question(
				'Does Alexander Sullivan have cats?',
				'Yes! Quynh (Cathy) Cao and I have two amazing cats named MuMu and JuJu. You can find pictures of them on my twitter: @AlexJSully.',
			),
		],
	},
	{
		'@context': 'https://schema.org/',
		'@type': 'WebPage',
		name: profile.siteTitle,
		speakable: {
			'@type': 'SpeakableSpecification',
			cssSelector: [
				'h2-description',
				'h3-description',
				'MuiCardContent-root',
				'MuiTypography-root',
				'responsibilities-bullets',
			],
		},
		url: profile.url,
	},
];

export default structuredData;
