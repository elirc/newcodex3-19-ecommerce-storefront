import { useMemo, useState } from "react";

type Variant = {
  id: string;
  color: string;
  size: string;
  priceCents: number;
  stock: number;
};

const variants: Variant[] = [
  { id: "v1", color: "Black", size: "Small", priceCents: 12900, stock: 18 },
  { id: "v2", color: "Black", size: "Large", priceCents: 14900, stock: 9 },
  { id: "v3", color: "Forest", size: "Large", priceCents: 14900, stock: 4 }
];

export default function App() {
  const [selectedId, setSelectedId] = useState("v2");
  const [cart, setCart] = useState<Array<{ variant: Variant; quantity: number }>>([]);
  const selected = variants.find((variant) => variant.id === selectedId)!;
  const total = useMemo(() => cart.reduce((sum, item) => sum + item.variant.priceCents * item.quantity, 0), [cart]);

  function addToCart() {
    setCart((current) => {
      const existing = current.find((item) => item.variant.id === selected.id);
      if (existing) return current.map((item) => item.variant.id === selected.id ? { ...item, quantity: item.quantity + 1 } : item);
      return [...current, { variant: selected, quantity: 1 }];
    });
  }

  return (
    <main className="store-shell">
      <section className="product">
        <div className="photo">Atlas</div>
        <div className="details">
          <h1>Atlas Travel Pack</h1>
          <p>A structured everyday bag with durable materials and travel-ready organization.</p>
          <label>
            Variant
            <select value={selectedId} onChange={(event) => setSelectedId(event.target.value)}>
              {variants.map((variant) => (
                <option key={variant.id} value={variant.id}>{variant.color} / {variant.size} / ${(variant.priceCents / 100).toFixed(2)}</option>
              ))}
            </select>
          </label>
          <button onClick={addToCart}>Add to cart</button>
        </div>
      </section>

      <aside className="cart">
        <h2>Cart</h2>
        {cart.map((item) => (
          <div className="cart-line" key={item.variant.id}>
            <span>{item.variant.color} {item.variant.size}</span>
            <strong>{item.quantity}</strong>
          </div>
        ))}
        <div className="total">${(total / 100).toFixed(2)}</div>
        <button disabled={cart.length === 0}>Checkout</button>
      </aside>
    </main>
  );
}
