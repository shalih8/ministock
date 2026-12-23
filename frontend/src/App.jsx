import { useCallback, useEffect, useMemo, useState } from 'react'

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

const emptyForm = {
  name: '',
  sku: '',
  category: 'Général',
  purchase_price: '',
  price: '',
  quantity: '',
  min_stock: '5',
}

const money = (value) =>
  `${Number(value || 0).toLocaleString('fr-FR')} F`

const formatDate = (value) => {
  if (!value) return '—'

  const date = new Date(String(value).replace(' ', 'T'))
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('fr-FR')
}

export default function App() {
  const [tab, setTab] = useState('dashboard')
  const [products, setProducts] = useState([])
  const [trashedProducts, setTrashedProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [categories, setCategories] = useState([])
  const [overview, setOverview] = useState({
    total_products: 0,
    stock_value: 0,
    sales_count: 0,
    revenue: 0,
    low_stock: 0,
    out_of_stock: 0,
    sales_by_day: [],
    top_products: [],
  })

  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [qty, setQty] = useState({})
  const [confirmId, setConfirmId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [customer, setCustomer] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Espèces')
  const [lines, setLines] = useState([
    { product_id: '', quantity: 1 },
  ])

  const loadProducts = useCallback(async (filters = {}) => {
    const params = new URLSearchParams()

    if (filters.search ?? search) {
      params.set('search', filters.search ?? search)
    }

    if (filters.category ?? category) {
      params.set('category', filters.category ?? category)
    }

    const response = await fetch(
      `${API}/products?${params.toString()}&t=${Date.now()}`,
      { cache: 'no-store' }
    )

    if (!response.ok) {
      throw new Error('Impossible de charger les produits')
    }

    return response.json()
  }, [search, category])

  const loadAll = useCallback(async () => {
    setRefreshing(true)
    setMessage('')
    setNotice('')

    try {
      const [p, o, c, d, t] = await Promise.all([
        loadProducts(),

        fetch(`${API}/orders?t=${Date.now()}`, {
          cache: 'no-store',
        }).then((r) => {
          if (!r.ok) throw new Error('Erreur commandes')
          return r.json()
        }),

        fetch(`${API}/products/categories?t=${Date.now()}`, {
          cache: 'no-store',
        }).then((r) => {
          if (!r.ok) throw new Error('Erreur catégories')
          return r.json()
        }),

        fetch(`${API}/dashboard?t=${Date.now()}`, {
          cache: 'no-store',
        }).then((r) => {
          if (!r.ok) throw new Error('Erreur tableau de bord')
          return r.json()
        }),

        fetch(`${API}/products/trash?t=${Date.now()}`, {
          cache: 'no-store',
        }).then((r) => {
          if (!r.ok) throw new Error('Erreur corbeille')
          return r.json()
        }),
      ])

      setProducts(p)
      setOrders(o)
      setCategories(c)
      setOverview(d)
      setTrashedProducts(t)
      setError('')
      setNotice('Données actualisées avec succès.')
    } catch (err) {
      console.error('Erreur actualisation :', err)
      setError(
        "Impossible d'actualiser les données. Vérifie que le serveur est lancé."
      )
    } finally {
      setRefreshing(false)
    }
  }, [loadProducts])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  useEffect(() => {
    if (tab !== 'products') return

    const timer = setTimeout(() => {
      loadProducts().then(setProducts).catch(() => {})
    }, 180)

    return () => clearTimeout(timer)
  }, [search, category, tab, loadProducts])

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

  const submitProduct = async (event) => {
    event.preventDefault()

    const body = {
      ...form,
      purchase_price: Number(form.purchase_price) || 0,
      price: Number(form.price) || 0,
      quantity: parseInt(form.quantity) || 0,
      min_stock: parseInt(form.min_stock) || 0,
    }

    const r = await call(
      editingId ? `/products/${editingId}` : '/products',
      editingId ? 'PUT' : 'POST',
      body
    )

    if (r.ok) {
      const successMessage = editingId
        ? `Produit « ${r.data.name} » modifié.`
        : `Produit « ${r.data.name} » ajouté.`

      setForm(emptyForm)
      setEditingId(null)
      await loadAll()
      setNotice(successMessage)
    }
  }

  const startEdit = (product) => {
    setEditingId(product.id)
    setForm({
      name: product.name,
      sku: product.sku || '',
      category: product.category || 'Général',
      purchase_price: product.purchase_price,
      price: product.price,
      quantity: product.quantity,
      min_stock: product.min_stock,
    })
  }

  const move = async (id, type) => {
    const q = parseInt(qty[id] ?? 1)

    if (!q || q <= 0) {
      return setMessage('Entre une quantité valide (nombre positif).')
    }

    const before = products.find((p) => p.id === id)

    const r = await call(
      `/products/${id}/movements`,
      'POST',
      { type, quantity: q }
    )

    if (r.ok) {
      const successMessage =
        `${r.data.product.name} : ${before ? before.quantity : '?'} → ${r.data.product.quantity}`

      await loadAll()
      setNotice(successMessage)
    }
  }

  const remove = async (id) => {
    if (confirmId !== id) {
      return setConfirmId(id)
    }

    setConfirmId(null)

    const r = await call(`/products/${id}`, 'DELETE')

    if (r.ok) {
      await loadAll()
      setNotice('Produit déplacé dans la corbeille.')
    }
  }

  const restoreProduct = async (id) => {
    const r = await call(`/products/${id}/restore`, 'POST')

    if (r.ok) {
      await loadAll()
      setNotice('Produit restauré dans le catalogue.')
    }
  }

  const permanentlyDeleteProduct = async (id) => {
    const confirmed = window.confirm(
      'Attention : cette suppression est définitive et irréversible. Continuer ?'
    )

    if (!confirmed) return

    const r = await call(`/products/${id}/permanent`, 'DELETE')

    if (r.ok) {
      await loadAll()
      setNotice('Produit supprimé définitivement.')
    }
  }

  const updateLine = (i, field, value) => {
    setLines(
      lines.map((line, index) =>
        index === i ? { ...line, [field]: value } : line
      )
    )
  }

  const createOrder = async (event) => {
    event.preventDefault()

    const items = lines
      .filter((line) => line.product_id)
      .map((line) => ({
        product_id: Number(line.product_id),
        quantity: parseInt(line.quantity),
      }))

    if (!items.length) {
      return setMessage('Ajoute au moins un produit à la commande.')
    }

    const r = await call('/orders', 'POST', {
      customer,
      payment_method: paymentMethod,
      items,
    })

    if (r.ok) {
      const successMessage =
        `Vente n°${r.data.id} créée pour ${r.data.customer} : ${money(r.data.total)}`

      setCustomer('')
      setPaymentMethod('Espèces')
      setLines([{ product_id: '', quantity: 1 }])

      await loadAll()
      setNotice(successMessage)
    }
  }

  const changeStatus = async (id, status) => {
    const r = await call(
      `/orders/${id}/status`,
      'PATCH',
      { status }
    )

    if (r.ok) {
      await loadAll()
      setNotice(`Commande n°${id} : ${STATUS[status]}`)
    }
  }

  const chartDays = useMemo(() => {
    const sales = overview.sales_by_day || []
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const days = []

    for (let i = 6; i >= 0; i--) {
      const date = new Date(today)
      date.setDate(today.getDate() - i)

      const day = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-')

      const sale = sales.find((item) => item.day === day)

      days.push({
        day,
        revenue: Number(sale?.revenue || 0),
        sales: Number(sale?.sales || 0),
      })
    }

    return days
  }, [overview.sales_by_day])

  const chartMax = useMemo(
    () =>
      Math.max(
        ...chartDays.map((item) => Number(item.revenue)),
        1
      ),
    [chartDays]
  )

  const weeklyRevenue = useMemo(
    () =>
      chartDays.reduce(
        (total, item) => total + Number(item.revenue || 0),
        0
      ),
    [chartDays]
  )

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <p className="eyebrow">CENTRE DE PILOTAGE</p>
          <h1>ministock</h1>
          <p className="sub">Votre activité, en un coup d’œil.</p>
        </div>

        <button
          className="primary top-action"
          onClick={() => {
            setTab('products')
            setEditingId(null)
            setForm(emptyForm)
          }}
        >
          + Nouveau produit
        </button>
      </header>

      <nav className="tabs" aria-label="Navigation principale">
        {[
          ['dashboard', 'Dashboard'],
          ['products', 'Produits'],
          ['orders', 'Ventes & commandes'],
          ['trash', `Corbeille (${trashedProducts.length})`],
        ].map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? 'tab active' : 'tab'}
            onClick={() => {
              setTab(key)
              setConfirmId(null)
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      {error && <p className="error">{error}</p>}
      {message && <p className="msg">{message}</p>}
      {notice && <p className="ok">{notice}</p>}

      {tab === 'dashboard' && (
        <section className="dashboard">
          <div className="section-heading">
            <div>
              <p className="eyebrow">APERÇU</p>
              <h2>Bonjour, voici votre activité</h2>
            </div>

            <button
              type="button"
              className="secondary"
              disabled={refreshing}
              onClick={loadAll}
            >
              {refreshing ? 'Actualisation...' : 'Actualiser'}
            </button>
          </div>

          <div className="metric-grid">
            <div className="metric blue">
              <span>Produits</span>
              <strong>{overview.total_products}</strong>
              <small>références actives</small>
            </div>

            <div className="metric purple">
              <span>Valeur du stock</span>
              <strong>{money(overview.stock_value)}</strong>
              <small>au prix de vente</small>
            </div>

            <div className="metric green">
              <span>Chiffre d’affaires</span>
              <strong>{money(overview.revenue)}</strong>
              <small>{overview.sales_count} vente(s)</small>
            </div>

            <div className="metric orange">
              <span>Alertes stock</span>
              <strong>
                {Number(overview.out_of_stock) + Number(overview.low_stock)}
              </strong>
              <small>
                {overview.out_of_stock} rupture(s), {overview.low_stock} faible(s)
              </small>
            </div>
          </div>

          <div className="dashboard-columns">
            <div className="panel chart-panel">
              <div className="panel-head">
                <div>
                  <h3>Évolution des ventes</h3>
                  <p>Chiffre d’affaires des 7 derniers jours</p>
                </div>

                <div className="chart-summary">
                  <span className="chart-total">{money(overview.revenue)}</span>
                  <small>Total depuis le début</small>
                  <span className="chart-weekly">
                    {money(weeklyRevenue)} sur 7 jours
                  </span>
                </div>
              </div>

              <div className="chart">
                {chartDays.map((item) => (
                  <div
                    className="bar-wrap"
                    key={item.day}
                    title={`${item.day} : ${money(item.revenue)}`}
                  >
                    <div
                      className="bar"
                      style={{
                        height: `${Math.max(
                          6,
                          (Number(item.revenue) / chartMax) * 100
                        )}%`,
                      }}
                    />
                    <small>{item.day.slice(5).replace('-', '/')}</small>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel">
              <div className="panel-head">
                <div>
                  <h3>Produits à surveiller</h3>
                  <p>Ruptures et stocks faibles</p>
                </div>

                <button
                  className="link-button"
                  onClick={() => setTab('products')}
                >
                  Voir tout
                </button>
              </div>

              {products
                .filter((p) => p.quantity <= p.min_stock)
                .slice(0, 5)
                .map((p) => (
                  <div className="alert-row" key={p.id}>
                    <span
                      className={
                        p.quantity === 0 ? 'dot red' : 'dot orange'
                      }
                    />
                    <div>
                      <strong>{p.name}</strong>
                      <small>{p.category || 'Général'}</small>
                    </div>
                    <b>{p.quantity} restant(s)</b>
                  </div>
                ))}

              {!products.some((p) => p.quantity <= p.min_stock) && (
                <p className="empty">Aucune alerte en cours.</p>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h3>Meilleures ventes</h3>
                <p>Produits les plus vendus depuis le début</p>
              </div>
            </div>

            <div className="top-list">
              {(overview.top_products || []).map((p, index) => (
                <div className="top-row" key={p.name}>
                  <span className="rank">{index + 1}</span>
                  <strong>{p.name}</strong>
                  <span>{p.quantity} unité(s)</span>
                </div>
              ))}

              {!(overview.top_products || []).length && (
                <p className="empty">
                  Les meilleures ventes apparaîtront ici.
                </p>
              )}
            </div>
          </div>
        </section>
      )}

      {tab === 'products' && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">CATALOGUE</p>
              <h2>
                {editingId
                  ? 'Modifier un produit'
                  : 'Gestion des produits'}
              </h2>
            </div>
          </div>

          <form className="product-form" onSubmit={submitProduct}>
            <input
              placeholder="Nom du produit"
              required
              value={form.name}
              onChange={(e) =>
                setForm({ ...form, name: e.target.value })
              }
            />

            <input
              placeholder="SKU / référence"
              value={form.sku}
              onChange={(e) =>
                setForm({ ...form, sku: e.target.value })
              }
            />

            <input
              placeholder="Catégorie"
              value={form.category}
              onChange={(e) =>
                setForm({ ...form, category: e.target.value })
              }
            />

            <input
              type="number"
              min="0"
              placeholder="Prix d’achat"
              value={form.purchase_price}
              onChange={(e) =>
                setForm({ ...form, purchase_price: e.target.value })
              }
            />

            <input
              type="number"
              min="0"
              placeholder="Prix de vente"
              value={form.price}
              onChange={(e) =>
                setForm({ ...form, price: e.target.value })
              }
            />

            <input
              type="number"
              min="0"
              placeholder="Quantité"
              value={form.quantity}
              onChange={(e) =>
                setForm({ ...form, quantity: e.target.value })
              }
            />

            <input
              type="number"
              min="0"
              placeholder="Seuil d’alerte"
              value={form.min_stock}
              onChange={(e) =>
                setForm({ ...form, min_stock: e.target.value })
              }
            />

            <button className="primary" type="submit">
              {editingId ? 'Enregistrer' : 'Ajouter le produit'}
            </button>

            {editingId && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setEditingId(null)
                  setForm(emptyForm)
                }}
              >
                Annuler
              </button>
            )}
          </form>

          <div className="toolbar">
            <input
              className="search"
              placeholder="Rechercher un produit ou SKU…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">Toutes les catégories</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>

            <span className="result-count">
              {products.length} résultat(s)
            </span>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Produit</th>
                  <th>Catégorie</th>
                  <th>Prix d’achat</th>
                  <th>Prix de vente</th>
                  <th>Marge</th>
                  <th>Stock</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {products.length === 0 && (
                  <tr>
                    <td colSpan="7" className="empty">
                      Aucun produit trouvé.
                    </td>
                  </tr>
                )}

                {products.map((p) => (
                  <tr
                    key={p.id}
                    className={p.quantity <= p.min_stock ? 'low' : ''}
                  >
                    <td>
                      <strong>{p.name}</strong>
                      <small className="table-sub">
                        {p.sku || 'Sans référence'}
                      </small>
                    </td>

                    <td>
                      <span className="category-pill">
                        {p.category || 'Général'}
                      </span>
                    </td>

                    <td>{money(p.purchase_price)}</td>
                    <td>{money(p.price)}</td>

                    <td className="profit">
                      {money(
                        Number(p.price) - Number(p.purchase_price)
                      )}
                    </td>

                    <td>
                      <strong>{p.quantity}</strong>
                      {p.quantity === 0 ? (
                        <span className="badge danger">Rupture</span>
                      ) : p.quantity <= p.min_stock ? (
                        <span className="badge">Stock bas</span>
                      ) : (
                        <span className="badge available">Disponible</span>
                      )}
                    </td>

                    <td>
                      <div className="actions">
                        <input
                          className="qty"
                          type="number"
                          min="1"
                          value={qty[p.id] ?? 1}
                          onChange={(e) =>
                            setQty({
                              ...qty,
                              [p.id]: e.target.value,
                            })
                          }
                        />

                        <button onClick={() => move(p.id, 'IN')}>
                          + Entrée
                        </button>

                        <button onClick={() => move(p.id, 'OUT')}>
                          − Sortie
                        </button>

                        <button
                          className="secondary"
                          onClick={() => startEdit(p)}
                        >
                          Modifier
                        </button>

                        <button
                          className="del"
                          onClick={() => remove(p.id)}
                        >
                          {confirmId === p.id
                            ? 'Confirmer ?'
                            : 'Supprimer'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'orders' && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">VENTES</p>
              <h2>Ventes & commandes</h2>
            </div>
          </div>

          <form className="order-form" onSubmit={createOrder}>
            <h3>Nouvelle vente</h3>

            <input
              placeholder="Nom du client"
              required
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
            />

            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option>Espèces</option>
              <option>Carte bancaire</option>
              <option>Mobile Money</option>
              <option>Virement</option>
              <option>Autre</option>
            </select>

            {lines.map((line, i) => (
              <div className="line" key={i}>
                <select
                  value={line.product_id}
                  onChange={(e) =>
                    updateLine(i, 'product_id', e.target.value)
                  }
                >
                  <option value="">Choisir un produit…</option>

                  {products.map((p) => (
                    <option
                      key={p.id}
                      value={p.id}
                      disabled={p.quantity <= 0}
                    >
                      {p.name} — {money(p.price)} (stock : {p.quantity})
                    </option>
                  ))}
                </select>

                <input
                  type="number"
                  min="1"
                  value={line.quantity}
                  onChange={(e) =>
                    updateLine(i, 'quantity', e.target.value)
                  }
                />

                {lines.length > 1 && (
                  <button
                    type="button"
                    className="del"
                    onClick={() =>
                      setLines(
                        lines.filter((_, index) => index !== i)
                      )
                    }
                  >
                    ×
                  </button>
                )}
              </div>
            ))}

            <div className="line">
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setLines([
                    ...lines,
                    { product_id: '', quantity: 1 },
                  ])
                }
              >
                + Ajouter un produit
              </button>

              <button className="primary" type="submit">
                Enregistrer la vente
              </button>
            </div>
          </form>

          {orders.length === 0 && (
            <p className="empty">Aucune vente pour l’instant.</p>
          )}

          {orders.map((o) => (
            <div className="card" key={o.id}>
              <div className="card-head">
                <strong>
                  Vente n°{o.id} — {o.customer}
                </strong>

                <span className="payment-pill">
                  {o.payment_method || 'Non précisé'}
                </span>

                <span className={`status ${o.status}`}>
                  {STATUS[o.status]}
                </span>
              </div>

              <ul>
                {o.items.map((item) => (
                  <li key={item.id}>
                    {item.product_name} × {item.quantity} (
                    {money(item.unit_price)})
                  </li>
                ))}
              </ul>

              <div className="card-head">
                <strong>Total : {money(o.total)}</strong>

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
        </section>
      )}

      {tab === 'trash' && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">PRODUITS SUPPRIMÉS</p>
              <h2>Corbeille</h2>
              <p className="sub">
                Les produits restent conservés ici jusqu’à leur restauration ou suppression définitive.
              </p>
            </div>

            <button
              type="button"
              className="secondary"
              disabled={refreshing}
              onClick={loadAll}
            >
              {refreshing ? 'Actualisation...' : 'Actualiser'}
            </button>
          </div>

          {trashedProducts.length === 0 ? (
            <div className="panel">
              <p className="empty">
                La corbeille est vide. Les produits supprimés apparaîtront ici.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Produit</th>
                    <th>Catégorie</th>
                    <th>Référence</th>
                    <th>Prix de vente</th>
                    <th>Date de suppression</th>
                    <th>Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {trashedProducts.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                      </td>

                      <td>{p.category || 'Général'}</td>

                      <td>{p.sku || 'Sans référence'}</td>

                      <td>{money(p.price)}</td>

                      <td>{formatDate(p.deleted_at)}</td>

                      <td>
                        <div className="actions">
                          <button
                            className="primary"
                            onClick={() => restoreProduct(p.id)}
                          >
                            Restaurer
                          </button>

                          <button
                            type="button"
                            className="del"
                            onClick={() => permanentlyDeleteProduct(p.id)}
                          >
                            Supprimer définitivement
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}