import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findFixedWait, findTypedFigure } from './benchmark.mjs';

describe('findTypedFigure', () => {
	it('finds a number that is typed, in a source and in a command', () => {
		assert.deepEqual(findTypedFigure('run();\n\tconsole.log("measure Queries: 14 count");'), {
			number: 2,
			line: 'console.log("measure Queries: 14 count");',
		});

		for (const text of [
			'echo measure Start: 1.5 ms',
			"print('measure Sent: 52000 bytes')",
			'measure A: 9 simulated ms',
		]) {
			assert.ok(findTypedFigure(text), text);
		}
	});

	it('takes a number that the program works out', () => {
		for (const text of [
			'console.log(`measure Queries: ${client.calls} count`);',
			'print(f"measure Queries: {calls} count")',
			String.raw`fmt.Printf("measure Queries: %d count\n", calls)`,
			'// Twice, because the first measure: 14 of them',
		]) {
			assert.equal(findTypedFigure(text), null, text);
		}
	});
});

describe('findFixedWait', () => {
	it('finds a wait in common languages', () => {
		for (const text of [
			'await new Promise((resolve) => setTimeout(resolve, 40));',
			'setInterval(tick, 10)',
			"import { setTimeout as wait } from 'node:timers/promises';",
			'time.sleep(0.04)',
			'await asyncio.sleep(delay)',
			'time.Sleep(40 * time.Millisecond)',
			'<-time.After(wait)',
			'Thread.sleep(40);',
			'std::thread::sleep(Duration::from_millis(40));',
			'std::this_thread::sleep_for(40ms);',
			'usleep(40000);',
			'nanosleep(&time, NULL);',
			'await sleep(40);',
			'sleepSync(40);',
			'SELECT pg_sleep(1);',
			'machine.sleep_ms(4)',
			'Sleep(100);',
			'await asyncSleep(40);',
			'syncSleep(500);',
			'blockingSleep(500);',
			'dataSleep(500);',
			'SELECT SLEEP(1);',
			'sleepAsync(40);',
			'sleepMs(40);',
			'sleep_milliseconds(40)',
			'await Task.Delay(40);',
			'delay(40)',
			'sleep 0.04',
			'npm start & sleep 2 && node bench.js',
			'Start-Sleep -Milliseconds 40',
		]) {
			assert.ok(findFixedWait(text), text);
		}
	});

	it('takes work that does not wait for a time', () => {
		for (const text of [
			'await new Promise((resolve) => setTimeout(resolve, 0));',
			'await new Promise((resolve) => setTimeout(resolve));',
			"await once(server, 'listening');",
			'const asleep = patients.filter((patient) => patient.isAsleep);',
			'# Counts the queries without any sleep',
			'const score = calculateSleepScore(nights);',
			'if (isAsleep(patient)) count += 1;',
			'if is_asleep(patient): count += 1',
			'const all = listSleepers(house);',
			'const delay = scene.delayOf(house);',
		]) {
			assert.equal(findFixedWait(text), null, text);
		}
	});
});
