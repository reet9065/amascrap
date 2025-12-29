#!/usr/bin/env node

const axiosCore = require("axios");
const cheerio = require("cheerio");
const { wrapper } = require("axios-cookiejar-support");
const tough = require("tough-cookie");
const ElementPicker = require("./lib/ElementPicker");
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const fsp = fs.promises;
const os = require("os");
const util = require("util");

const unlink = util.promisify(fs.unlink);
const readdir = util.promisify(fs.readdir);

async function deleteSellerFiles(sellerId) {
    const dir = process.cwd();
    const files = await readdir(dir);

    for (const file of files) {
        const fullPath = path.join(dir, file);

        // ✅ Match:
        // 1. Exact filename == SELLER_ID
        // 2. SELLER_ID.anything
        if (file === sellerId || file.startsWith(sellerId + ".")) {
            await unlink(fullPath);
            console.log(`Deleted existing file: ${file}`);
        }
    }
}

/* ================= CLI INPUT ================= */

const rlCLI = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

function ask(q) {
    return new Promise((res) => rlCLI.question(q, res));
}

async function askSellerId() {
    while (true) {
        const v = (await ask("Enter Seller ID: ")).trim();
        if (v) return v;
        console.log("❌ Seller ID cannot be empty");
    }
}

async function askPositiveInt(label) {
    while (true) {
        const input = await ask(`${label} (press Enter for all): `);

        // ✅ empty input → no limit
        if (input.trim() === "") {
            return null;
        }

        const v = Number(input);

        if (Number.isInteger(v) && v > 0) {
            return v;
        }

        console.log("❌ Enter a positive integer or press Enter to scrape all");
    }
}

/**
 * Concurrency:
 * - Default = 2
 * - Press Enter to accept default
 */
async function askConcurrency(defaultVal = 2) {
    while (true) {
        const input = (await ask(`Concurrency [default ${defaultVal}]: `)).trim();

        if (input === "") return defaultVal;

        const v = parseInt(input, 10);
        if (Number.isInteger(v) && v > 0) return v;

        console.log("❌ Concurrency must be an integer > 0");
    }
}

/* ================= GLOBAL CONFIG ================= */

const REQUEST_DELAY_MIN = 1000;
const REQUEST_DELAY_MAX = 3000;
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT = 15000;

let SELLER_ID;
let BASE_URL;
let MAX_LISTING_SCRAP;
let CONCURRENCY;

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

function randomDelay(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function extractASIN(url) {
    const m = url.match(/\/dp\/([A-Z0-9]{10})/);
    return m ? m[1] : null;
}

const USER_AGENTS = [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/119.0.0.0",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/118.0.0.0",
];

function getRandomUserAgent() {
    return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

function createSession() {
    const jar = new tough.CookieJar();
    return wrapper(
        axiosCore.create({
            jar,
            withCredentials: true,
            timeout: REQUEST_TIMEOUT,
            validateStatus: () => true,
        })
    );
}

/* ================= NETWORK HELPERS ================= */

async function withRetry(fn, retries = MAX_RETRIES) {
    try {
        return await fn();
    } catch (e) {
        if (retries > 0) {
            const backoff = randomDelay(REQUEST_DELAY_MIN, REQUEST_DELAY_MAX);
            console.warn(`⚠️ Retry in ${backoff}ms | ${e.message}`);
            await sleep(backoff);
            return withRetry(fn, retries - 1);
        }
        throw e;
    }
}

/* ================= SCRAPERS ================= */

async function fetchLinksForPage(pageNum) {
    const client = createSession();
    const url = `${BASE_URL}${pageNum}`;

    try {
        const res = await withRetry(() =>
            client.get(url, {
                headers: {
                    "User-Agent": getRandomUserAgent(),
                    "Accept-Language": "en-IN,en;q=0.9",
                },
            })
        );

        const $ = cheerio.load(res.data);
        const links = [];

        $(".s-product-image-container > div > span > a").each((_, el) => {
            const href = $(el).attr("href");
            if (href) {
                links.push({
                    productLink: `https://www.amazon.in${href.split("?")[0]}`,
                    variantOF: "-",
                });
            }
        });

        await sleep(randomDelay(REQUEST_DELAY_MIN, REQUEST_DELAY_MAX));
        return links;
    } catch {
        return [];
    }
}

async function fetchProduct(url) {
    // console.log(url);
    const client = createSession();

    try {
        const res = await withRetry(() =>
            client.get(url.productLink, {
                headers: {
                    "User-Agent": getRandomUserAgent(),
                    "Accept-Language": "en-IN,en;q=0.9",
                },
            })
        );

        if (res.status !== 200) throw new Error();

        const $ = cheerio.load(res.data);
        const picker = new ElementPicker($, url.variantOF === "-");
        console.log(
            `[${extractASIN(url.productLink)}] -> ` +
            `T-${picker.productTitle?.trim().length ? 1 : 0} | ` +
            `SP-${picker.productSP ? 1 : 0} | ` +
            `MRP-${picker.productMRP ? 1 : 0} | ` +
            `A-${picker.aboutProduct?.length ? 1 : 0} | ` +
            `S-${Object.keys(picker.productSpecification).length ? 1 : 0} | ` +
            `I-${picker.productImages.length} | ` +
            `V-${picker.avialableVariants.length}`
        );


        return {
            Asin: extractASIN(url.productLink),
            URL: url.productLink,
            variantOF: url.variantOF,
            Title: picker.productTitle,
            MRP: picker.productMRP,
            SP: picker.productSP,
            AboutPointer: picker.aboutProduct,
            Specification: picker.productSpecification,
            Images: picker.productImages,
            variants: picker.avialableVariants,
        };
    } catch {
        return null;
    }
}

/* ================= FILE WRITE ================= */

async function writeLineToFile(text) {
    const filePath = path.resolve(SELLER_ID);
    await fs.promises.appendFile(filePath, text + "\n", "utf8");
}

/* ================= MAIN SCRAPER ================= */

let Max_image_found_in_Listing = 0;

async function scrapeSellerProducts() {
    let page = 1;
    let totalScraped = 0;

    const queue = [];
    const active = [];

    const hasLimit =
        Number.isInteger(MAX_LISTING_SCRAP) && MAX_LISTING_SCRAP > 0;

    while (true) {
        // 🔴 stop fetching new pages ONLY if limit reached
        if (hasLimit && totalScraped >= MAX_LISTING_SCRAP) break;

        const pageLinks = await fetchLinksForPage(page);
        if (!pageLinks.length) break;

        queue.push(...pageLinks);

        while (queue.length) {
            if (hasLimit && totalScraped >= MAX_LISTING_SCRAP) break;

            const item = queue.shift();

            const task = fetchProduct(item)
                .then(async (res) => {
                    if (!res) return;

                    // enqueue variants safely
                    if (res.variants?.length) {
                        for (const variant of res.variants) {
                            queue.push({
                                productLink: `https://www.amazon.in/dp/${variant}`,
                                variantOF: extractASIN(item.productLink)
                            });
                        }
                    }

                    Max_image_found_in_Listing = Math.max(
                        Max_image_found_in_Listing,
                        res.Images.length
                    );

                    const row = [
                        res.Asin,
                        res.URL,
                        res.variantOF,
                        res.Title,
                        res.MRP,
                        res.SP,
                        JSON.stringify(res.AboutPointer),
                        JSON.stringify(res.Specification),
                        ...res.Images,
                    ]
                        .map(v =>
                            v == null
                                ? "-"
                                : `"${String(v).replace(/"/g, '""').replace(/\n/g, " ")}"`
                        )
                        .join(",");

                    await writeLineToFile(row);
                    totalScraped++;
                })
                .finally(() => {
                    const idx = active.indexOf(task);
                    if (idx > -1) active.splice(idx, 1);
                });

            active.push(task);

            if (active.length >= CONCURRENCY) {
                await Promise.race(active);
            }
        }

        // wait for in-flight tasks (including variants)
        await Promise.all(active);

        page++;
    }

    console.log(`✅ Scraped ${totalScraped} products`);
}


/* ================= CSV GENERATOR (STREAM) ================= */

async function generateCSVWithHeader() {
    const inputFile = path.resolve(SELLER_ID);          // raw text file (NO extension)
    const tempCSV = path.resolve(`${SELLER_ID}.csv`);   // generated CSV

    const rs = fs.createReadStream(inputFile, "utf8");
    const ws = fs.createWriteStream(tempCSV, "utf8");

    const headers = [
        "ASIN",
        "URL",
        "VariantOf",
        "Title",
        "MRP",
        "SP",
        "AboutPointer",
        "Specification",
    ];

    for (let i = 1; i <= Max_image_found_in_Listing; i++) {
        headers.push(`Image${i}`);
    }

    ws.write(headers.join(",") + "\n");

    const rl = readline.createInterface({ input: rs, crlfDelay: Infinity });
    rl.on("line", (l) => l.trim() && ws.write(l + "\n"));

    await new Promise((resolve) => rl.on("close", resolve));
    ws.end();

    // ensure CSV write completed
    await new Promise((resolve) => ws.on("finish", resolve));

    // 📥 move CSV to Downloads
    const downloadsDir = path.join(os.homedir(), "Downloads");
    const finalCSVPath = path.join(downloadsDir, `${SELLER_ID}.csv`);

    await fsp.rename(tempCSV, finalCSVPath);

    // 🗑️ delete raw text file (NO EXTENSION)
    await fsp.unlink(inputFile);

    console.log("✅ CSV created & moved:", finalCSVPath);
}

/* ================= BOOTSTRAP ================= */

(async () => {
    SELLER_ID = await askSellerId();
     // 🔥 Delete old files BEFORE running the script
    await deleteSellerFiles(SELLER_ID);
    MAX_LISTING_SCRAP = await askPositiveInt("Max listings to scrape: ");
    CONCURRENCY = await askConcurrency(2);

    BASE_URL = `https://www.amazon.in/s?i=merchant-items&me=${SELLER_ID}&s=popularity-rank&fs=true&page=`;

    rlCLI.close();

    await scrapeSellerProducts();
    await generateCSVWithHeader();
})().catch(console.error);
