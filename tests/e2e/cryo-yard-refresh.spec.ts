import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const route = "/work/cryo-flow-sim/";
const family = "/media/cryo-flow-sim-yard/";
const manifestPath = "apps/web/src/data/cryo-yard-media-manifest.json";

type Manifest = {
	budget: { new_media_bytes_max: number; poster_bytes_max: number };
	items: {
		file: string;
		bytes: number;
		sha256: string;
		capture_class: string;
	}[];
};

test("yard refresh media matches its manifest and stays inside its budget", async ({
	request,
}) => {
	const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
	expect(manifest.items.length).toBeGreaterThanOrEqual(10);
	const total = manifest.items.reduce((sum, item) => sum + item.bytes, 0);
	expect(total).toBeLessThanOrEqual(manifest.budget.new_media_bytes_max);
	for (const item of manifest.items) {
		expect(item.capture_class).toMatch(/qualitative/i);
		if (item.file.endsWith(".webp")) {
			expect(item.bytes).toBeLessThanOrEqual(manifest.budget.poster_bytes_max);
		}
		const disk = readFileSync(join("apps/web/public", family, item.file));
		expect(disk.length).toBe(item.bytes);
		expect(createHash("sha256").update(disk).digest("hex")).toBe(item.sha256);
		const served = await request.get(`${family}${item.file}`);
		expect(served.status()).toBe(200);
		expect(
			createHash("sha256")
				.update(await served.body())
				.digest("hex"),
		).toBe(item.sha256);
	}
});

test("negative control: one flipped byte fails the manifest hash check", async ({
	request,
}) => {
	const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
	const item = manifest.items[0];
	const served = Buffer.from(
		await (await request.get(`${family}${item.file}`)).body(),
	);
	expect(createHash("sha256").update(served).digest("hex")).toBe(item.sha256);
	served[served.length >> 1] ^= 0xff;
	expect(createHash("sha256").update(served).digest("hex")).not.toBe(
		item.sha256,
	);
});

test("the yard leads the page and keeps its limits language", async ({
	page,
}) => {
	await page.goto(route);
	const main = page.locator("main");
	await expect(main).toContainText(/five-area cryogenic storage yard/i);
	await expect(main).toContainText(
		/not a plant design|not a process or plant design/i,
	);
	await expect(main).toContainText(/no live-equipment writes/i);
	await expect(main).toContainText(/Verification can crowd out delivery/i);
	await expect(main).not.toContainText(/digital twin of the yard|live yard/i);
	await expect(
		page.locator(`video:has(source[src^="${family}"])`),
	).not.toHaveCount(0);
});

test("the flythrough and nitrogen-area film play and seek", async ({
	page,
}) => {
	await page.goto(route);
	for (const name of ["yard-flythrough-1280.mp4", "lin-area-film-1280.mp4"]) {
		const clip = page
			.locator(`video[controls]:has(source[src="${family}${name}"])`)
			.first();
		await expect(clip).toHaveCount(1);
		await clip.scrollIntoViewIfNeeded();
		await clip.evaluate(async (element) => {
			const video = element as HTMLVideoElement;
			video.muted = true;
			await video.play();
		});
		await expect
			.poll(() => clip.evaluate((el) => (el as HTMLVideoElement).currentTime))
			.toBeGreaterThan(0.1);
		const target = await clip.evaluate((el) => {
			const video = el as HTMLVideoElement;
			video.pause();
			video.currentTime = video.duration * 0.65;
			return video.currentTime;
		});
		expect(target).toBeGreaterThan(1);
		await clip.evaluate((el) => (el as HTMLVideoElement).pause());
	}
});
