import sys, asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=["--no-sandbox"])
        for f in sys.argv[1:]:
            pg = await b.new_page(device_scale_factor=2)
            await pg.goto("file://"+f); el = await pg.query_selector("svg")
            await el.screenshot(path=f.replace(".svg",".png")); await pg.close()
        await b.close()
asyncio.run(main())
