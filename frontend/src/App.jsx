import { useEffect, useState } from 'react'

const API = import.meta.env.VITE_API_URL || '/api'
const STATUS = {
  pending: 'En attente',
  paid: 'Payée',
  delivered: 'Livrée',
  cancelled: 'Annulée',
}

const NEXT = {
  pending: [['paid', 'Marquer payée'], ['cancelled', 'Annuler']],
  paid: [['delivered', 'Marquer livrée'], ['cancelled', 'Annuler']],
  delivered: [],
  cancelled: [],
}

export default function App() {
  const [tab, setTab] = useState('products')
  const [products, setProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [qty, setQty] = useState({})
  const [confirmId, setConfirmId] = useState(null)
  const [form, setForm] = useState({ name: '', price: '', quantity: '', min_stock: '5' })
  const [customer, setCustomer] = useState('')
  const [lines, setLines] = useState([{ product_id: '', quantity: 1 }])

  const loadAll = async () => {
    try {
      const t = Date.now()
      const [p, o] = await Promise.all([
        fetch(`${API}/products?t=${t}`, { cache: 'no-store' }).then((r) => r.json()),
        fetch(`${API}/orders?t=${t}`, { cache: 'no-store' }).then((r) => r.json()),
      ])
      setProducts(p)
      setOrders(o)
      setError('')
    } catch {
      setError("Impossible de joindre l'API. Le serveur est-il lancé ?")
    }
  }

  useEffect(() => {
    loadAll()
  }, [])

  const call = async (url, method, body) => {
    try {
      const res = await fetch(`${API}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      })
      const data = res.status === 204 ? null : await res.json()
      if (!res.ok) {
        setNotice('')
        setMessage((data && data.error) || 'Erreur')
        return { ok: false, data: null }
      }
      setMessage('')
      return { ok: true, data }
    } catch {
      setNotice('')
      setMessage("Impossible de joindre l'API. Le serveur est-il lancé ?")
      return { ok: false, data: null }
    }
  }

  // ----- Produits -----
  const addProduct = async (e) => {
    e.preventDefault()
    const r = await call('/products', 'POST', {
      name: form.name,
      price: Number(form.price) || 0,
      quantity: parseInt(form.quantity) || 0,
      min_stock: parseInt(form.min_stock) || 5,
    })
    if (r.ok) {
      setNotice(`Produit « ${r.data.name} » ajouté.`)
      setForm({ name: '', price: '', quantity: '', min_stock: '5' })
      await loadAll()
    }
  }

  const move = async (id, type) => {
    const q = parseInt(qty[id] ?? 1)
    if (!q || q <= 0) {
      setNotice('')
      setMessage('Entre une quantité valide (nombre positif).')
      return
    }
    const before = products.find((p) => p.id === id)
    const r = await call(`/products/${id}/movements`, 'POST', { type, quantity: q })
    if (r.ok) {
      setNotice(
        `${r.data.product.name} : ${before ? before.quantity : '?'} → ${r.data.product.quantity}`
      )
      await loadAll()
    }
  }

  const remove = async (id) => {
    if (confirmId !== id) {
      setConfirmId(id)
      return
    }
    setConfirmId(null)
    const r = await call(`/products/${id}`, 'DELETE')
    if (r.ok) {
      setNotice('Produit supprimé.')
      await loadAll()
    }
  }

  // ----- Commandes -----
  const updateLine = (i, field, value) =>
    setLines(lines.map((l, idx) => (idx === i ? { ...l, [field]: value } : l)))

  const createOrder = async (e) => {
    e.preventDefault()
    const items = lines
      .filter((l) => l.product_id)
      .map((l) => ({ product_id: Number(l.product_id), quantity: parseInt(l.quantity) }))
    if (items.length === 0) {
      setNotice('')
      setMessage('Ajoute au moins un produit à la commande.')
      return
    }
    const r = await call('/orders', 'POST', { customer, items })
    if (r.ok) {
      setNotice(`Commande n°${r.data.id} créée pour ${r.data.customer} : ${r.data.total} F`)
      setCustomer('')
      setLines([{ product_id: '', quantity: 1 }])
      await loadAll()
    }
  }

  const changeStatus = async (id, status) => {
    const r = await call(`/orders/${id}/status`, 'PATCH', { status })
    if (r.ok) {
      setNotice(`Commande n°${id} : ${STATUS[status]}`)
      await loadAll()
    }
  }

  return (
    <div className="app">
      <h1>ministock</h1>
      <p className="sub">Gestion des produits, des stocks et des commandes</p>

      <div className="tabs">
        <button
          className={tab === 'products' ? 'tab active' : 'tab'}
          onClick={() => setTab('products')}
        >
          Produits
        </button>
        <button
          className={tab === 'orders' ? 'tab active' : 'tab'}
          onClick={() => setTab('orders')}
        >
          Commandes
        </button>
      </div>

      {error && <p className="error">{error}</p>}
      {message && <p className="msg">{message}</p>}
      {notice && <p className="ok">{notice}</p>}

      {tab === 'products' && (
        <>
          <form className="add" onSubmit={addProduct}>
            <input
              placeholder="Nom du produit"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="Prix"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="Quantité"
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="Seuil d'alerte"
              value={form.min_stock}
              onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
            />
            <button type="submit">Ajouter</button>
          </form>

          <table>
            <thead>
              <tr>
                <th>Produit</th>
                <th>Prix</th>
                <th>Stock</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {products.length === 0 && (
                <tr>
                  <td colSpan="4" className="empty">Aucun produit pour l'instant.</td>
                </tr>
              )}
              {products.map((p) => (
                <tr key={p.id} className={p.quantity <= p.min_stock ? 'low' : ''}>
                  <td>{p.name}</td>
                  <td>{p.price} F</td>
                  <td>
                    {p.quantity}
                    {p.quantity <= p.min_stock && <span className="badge">Stock bas</span>}
                  </td>
                  <td className="actions">
                    <input
                      className="qty"
                      type="number"
                      min="1"
                      value={qty[p.id] ?? 1}
                      onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })}
                    />
                    <button onClick={() => move(p.id, 'IN')}>+ Entrée</button>
                    <button onClick={() => move(p.id, 'OUT')}>− Sortie</button>
                    <button
                      className={confirmId === p.id ? 'del warn' : 'del'}
                      onClick={() => remove(p.id)}
                      onBlur={() => setConfirmId(null)}
                    >
                      {confirmId === p.id ? 'Confirmer ?' : 'Supprimer'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {tab === 'orders' && (
        <>
          <form className="order-form" onSubmit={createOrder}>
            <h3>Nouvelle commande</h3>
            <input
              placeholder="Nom du client"
              required
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
            />
            {lines.map((l, i) => (
              <div className="line" key={i}>
                <select
                  value={l.product_id}
                  onChange={(e) => updateLine(i, 'product_id', e.target.value)}
                >
                  <option value="">Choisir un produit…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.quantity <= 0}>
                      {p.name} — {p.price} F (stock : {p.quantity})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  value={l.quantity}
                  onChange={(e) => updateLine(i, 'quantity', e.target.value)}
                />
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="del"
                    onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <div className="line">
              <button
                type="button"
                className="secondary"
                onClick={() => setLines([...lines, { product_id: '', quantity: 1 }])}
              >
                + Ajouter un produit
              </button>
              <button type="submit">Créer la commande</button>
            </div>
          </form>

          {orders.length === 0 && <p className="empty">Aucune commande pour l'instant.</p>}
          {orders.map((o) => (
            <div className="card" key={o.id}>
              <div className="card-head">
                <strong>
                  Commande n°{o.id} — {o.customer}
                </strong>
                <span className={`status ${o.status}`}>{STATUS[o.status]}</span>
              </div>
              <ul>
                {o.items.map((it) => (
                  <li key={it.id}>
                    {it.product_name} × {it.quantity} ({it.unit_price} F)
                  </li>
                ))}
              </ul>
              <div className="card-head">
                <strong>Total : {o.total} F</strong>
                <div className="actions">
                  {NEXT[o.status].map(([status, label]) => (
                    <button
                      key={status}
                      className={status === 'cancelled' ? 'del' : ''}
                      onClick={() => changeStatus(o.id, status)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  )
}