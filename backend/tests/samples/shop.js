/** A cart. */
class Cart {
  /** @param {Customer} customer */
  constructor(customer) {
    this.customer = customer;
    this.items = [];
    this.total = 0;
    this.logger = new Logger();
  }
  add(item, qty = 1) {
    if (qty > 5 && item) { this.items.push(item); }
    else if (qty === 0) { return; }
    return this.items.length > 3 ? 1 : 2;
  }
  get size() { return this.items.length; }
}
class Customer { constructor(name) { this.name = name; } }
class Logger {}
class PremiumCart extends Cart { }
function legacy(a, b) { return a && b || 77; }
function Legacy2(x) { this.x = x; }
Legacy2.prototype.run = function () { return this.x; };
const arrow = (n) => { if (n) { return 1; } return 2; };
