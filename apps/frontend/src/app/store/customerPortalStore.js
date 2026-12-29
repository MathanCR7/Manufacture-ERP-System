import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const useCustomerPortalStore = create(
  persist(
    (set, get) => ({
      token: null,
      account: null,
      customer: null,
      cart: [],

      setSession: (token, account, customer) => set({ token, account, customer }),
      clearSession: () => set({ token: null, account: null, customer: null, cart: [] }),

      addToCart: (product, qty = 1) => {
        const current = get().cart || [];
        const existing = current.find((item) => item.productId === product.id);
        if (existing) {
          set({
            cart: current.map((item) =>
              item.productId === product.id
                ? { ...item, quantity: Number(item.quantity || 1) + Number(qty || 1) }
                : item
            )
          });
        } else {
          set({
            cart: [
              ...current,
              {
                productId: product.id,
                code: product.code,
                name: product.name,
                uomName: product.uomName || 'PCS',
                imageUrl: product.imageUrl || null,
                salePrice: Number(product.salePrice || 0),
                gstRate: Number(product.gstRate ?? 18),
                minOrderQty: Math.max(1, Number(product.minOrderQty || 1)),
                quantity: Number(qty || 1)
              }
            ]
          });
        }
      },

      updateCartQty: (productId, quantity) => {
        const parsed = Math.max(0, Number(quantity || 0));
        if (parsed <= 0) {
          set({ cart: (get().cart || []).filter((i) => i.productId !== productId) });
          return;
        }
        set({
          cart: (get().cart || []).map((i) =>
            i.productId === productId ? { ...i, quantity: parsed } : i
          )
        });
      },

      removeFromCart: (productId) => {
        set({ cart: (get().cart || []).filter((i) => i.productId !== productId) });
      },

      clearCart: () => set({ cart: [] })
    }),
    {
      name: 'customer-portal-storage'
    }
  )
);

export default useCustomerPortalStore;
