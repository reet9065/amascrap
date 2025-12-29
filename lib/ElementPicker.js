// Works for amazon.in product pages

class ElementPicker {
  constructor(page, searchForVariants) {
    if (!page) {
      throw new Error("Need cheerio page instance ($)");
    }

    this.$ = page;
    this.searchForVariants = searchForVariants;
    this.variantOF="-";
    this.productTitle = null;
    this.productSP = null;
    this.productMRP = null;
    this.aboutProduct = null;
    this.productSpecification = {};
    this.productImages = [];
    this.avialableVariants=[];

    this.init();
  }

  init() {
    if(this.searchForVariants){
      this.#searchForVariants();
    }
    this.#productTitle();
    this.#productSP();
    this.#productMRP();
    this.#aboutProduct();
    this.#productSpecification();
    this.#productImages();
  }

  // this will search for the variant in existing listing 
  #searchForVariants(){
    let variant = this.$('#tp-inline-twister-dim-values-container > ul > li');

    variant.each((_,li) => {
      const asin = this.$(li).attr('data-asin');
      if(asin){
        this.avialableVariants.push(asin);
      }
    })


  }
  // Product title
  #productTitle() {
    this.productTitle = this.$("#productTitle").text().trim() || null;
  }

  // Selling price
  #productSP() {
    this.productSP = this.$(
      "#corePriceDisplay_desktop_feature_div span.a-price-whole"
    )
      .first()
      .text()
      .trim() || null;
  }

  // MRP
  #productMRP() {
    // this.productMRP = this.$(
    //   "#corePriceDisplay_desktop_feature_div span.a-size-small.a-color-secondary"
    // )
    //   .first()
    //   .text()
    //   .replace(/[^\d]/g, "")
    //   .trim() || null;

      const mrpSelector =
            "#corePriceDisplay_desktop_feature_div > div.a-section.a-spacing-small.aok-align-center > span > span.aok-relative > span.a-size-small.a-color-secondary.aok-align-center.basisPrice > span > span:nth-child(2)";

      this.productMRP = this.$(mrpSelector).text().trim();
  }

  // About product
  #aboutProduct() {
    const selectors = [
      "#feature-bullets > ul li",
      ".a-expander-partial-collapse-content ul li",
    ];

    let items = this.$();

    for (const selector of selectors) {
      items = this.$(selector);
      if (items.length) break;
    }

    const points = [];
    items.each((_, li) => {
      const text = this.$(li).text().trim();
      if (text) points.push(text);
    });

    this.aboutProduct = points.join("\n") || null;
  }

  // Product specification table
  #productSpecification() {
    const rows = this.$("#productDetails_techSpec_section_1 tr");

    rows.each((_, row) => {
      const key = this.$(row).find("th").text().trim();
      const value = this.$(row).find("td").text().trim();

      if (key && value) {
        this.productSpecification[key] = value;
      }
    });
  }

  // Product images
  #productImages() {
    const scriptTag = this.$('script[type="text/javascript"]')
      .filter((_, el) => {
        const html = this.$(el).html();
        return html && html.includes("ImageBlockATF");
      })
      .first()
      .html();

    if (!scriptTag) return;

    const match = scriptTag.match(/var data = ({[\s\S]*?});/);
    if (!match) return;

    try {
      const data = Function(`"use strict"; return (${match[1]})`)();
      const images = data?.colorImages?.initial || [];

      this.productImages = images
        .map(img => img.hiRes || img.large)
        .filter(Boolean);
    } catch (err) {
      console.error("❌ Image parse error:", err.message);
    }
  }
}

module.exports = ElementPicker;
