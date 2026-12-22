// Writes encoded video frames as a WebM file, with an index so that a player can seek in it.

/** Identifiers from the Matroska specification, https://www.matroska.org/technical/elements.html. */
const ID = {
	ebml: 0x1a45dfa3,
	ebmlVersion: 0x4286,
	ebmlReadVersion: 0x42f7,
	ebmlMaxIdLength: 0x42f2,
	ebmlMaxSizeLength: 0x42f3,
	docType: 0x4282,
	docTypeVersion: 0x4287,
	docTypeReadVersion: 0x4285,
	segment: 0x18538067,
	info: 0x1549a966,
	timestampScale: 0x2ad7b1,
	duration: 0x4489,
	muxingApp: 0x4d80,
	writingApp: 0x5741,
	tracks: 0x1654ae6b,
	trackEntry: 0xae,
	trackNumber: 0xd7,
	trackUid: 0x73c5,
	trackType: 0x83,
	codecId: 0x86,
	video: 0xe0,
	pixelWidth: 0xb0,
	pixelHeight: 0xba,
	cues: 0x1c53bb6b,
	cuePoint: 0xbb,
	cueTime: 0xb3,
	cueTrackPositions: 0xb7,
	cueTrack: 0xf7,
	cueClusterPosition: 0xf1,
	cluster: 0x1f43b675,
	timestamp: 0xe7,
	simpleBlock: 0xa3,
};

/** One tick is a millisecond, in nanoseconds. */
const TICK = 1_000_000;

const NAME = 'create-pr-artifacts';

/** Returns a whole number in the fewest bytes, or in `length` bytes. */
function uint(value, length = Math.max(1, Math.ceil(value.toString(16).length / 2))) {
	return Buffer.from(value.toString(16).padStart(length * 2, '0'), 'hex');
}

/** Returns one element: its identifier, its size in eight bytes, and its content. */
function element(id, ...parts) {
	const content = Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part) : part)));

	return Buffer.concat([uint(id), Buffer.from([0x01]), uint(content.length, 7), content]);
}

/** Returns one group of frames, which starts at a frame that needs no other. */
function cluster(frames) {
	const start = frames[0].at;
	const blocks = frames.map(({ at, key, data }) => {
		const header = Buffer.from([0x81, 0, 0, key ? 0x80 : 0]);

		header.writeInt16BE(at - start, 1);

		return element(ID.simpleBlock, header, data);
	});

	return { start, bytes: element(ID.cluster, element(ID.timestamp, uint(start)), ...blocks) };
}

/**
 * Returns a silent WebM video of VP8 frames.
 *
 * @param {{ at: number, key: boolean, data: Buffer }[]} frames The frames in order, each with the millisecond at which
 *     it appears. The first is a key frame.
 * @param {{ width: number, height: number, ms: number }} video Size and length.
 * @returns {Buffer} The file.
 */
export function toWebm(frames, { width, height, ms }) {
	const groups = [];

	for (const frame of frames) {
		if (frame.key) {
			groups.push([]);
		}

		groups.at(-1).push(frame);
	}

	const length = Buffer.alloc(8);

	length.writeDoubleBE(ms);

	const clusters = groups.map(cluster);
	const head = Buffer.concat([
		element(
			ID.info,
			element(ID.timestampScale, uint(TICK)),
			element(ID.duration, length),
			element(ID.muxingApp, NAME),
			element(ID.writingApp, NAME),
		),
		element(
			ID.tracks,
			element(
				ID.trackEntry,
				element(ID.trackNumber, uint(1)),
				element(ID.trackUid, uint(1)),
				element(ID.trackType, uint(1)),
				element(ID.codecId, 'V_VP8'),
				element(ID.video, element(ID.pixelWidth, uint(width)), element(ID.pixelHeight, uint(height))),
			),
		),
	]);
	// Positions take eight bytes each, so the index is as long whatever they are.
	const index = (offset) => {
		let position = offset;

		return element(
			ID.cues,
			...clusters.map(({ start, bytes }) => {
				const point = element(
					ID.cuePoint,
					element(ID.cueTime, uint(start)),
					element(
						ID.cueTrackPositions,
						element(ID.cueTrack, uint(1)),
						element(ID.cueClusterPosition, uint(position, 8)),
					),
				);

				position += bytes.length;

				return point;
			}),
		);
	};

	return Buffer.concat([
		element(
			ID.ebml,
			element(ID.ebmlVersion, uint(1)),
			element(ID.ebmlReadVersion, uint(1)),
			element(ID.ebmlMaxIdLength, uint(4)),
			element(ID.ebmlMaxSizeLength, uint(8)),
			element(ID.docType, 'webm'),
			element(ID.docTypeVersion, uint(4)),
			element(ID.docTypeReadVersion, uint(2)),
		),
		element(ID.segment, head, index(head.length + index(0).length), ...clusters.map(({ bytes }) => bytes)),
	]);
}
