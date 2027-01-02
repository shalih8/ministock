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

const EXPENSE_CATEGORIES = [
  'Transport et livraison',
  'Loyer',
  'Eau et électricité',
  'Salaires',
  'Emballages',
  'Publicité',
  'Entretien et réparations',
  'Autres',
]

const emptyForm = {
  name: '',
  sku: '',
  category: 'Général',
  purchase_price: '',
  price: '',
  quantity: '',
  min_stock: '5',
  image_url: '',
}

const money = (value) =>
  `${Number(value || 0).toLocaleString('fr-FR')} F`

const navigationIcons = {
  dashboard: 'M3 3h8v8H3z M13 3h8v5h-8z M13 10h8v11h-8z M3 13h8v8H3z',
  products: 'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z M3.3 7 12 12l8.7-5 M12 22V12',
  orders: 'M8 6h13 M8 12h13 M8 18h13 M3 6h.01 M3 12h.01 M3 18h.01',
  management: 'M12 2v20 M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v5 M14 11v5',
  admin: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z M9 12l2 2 4-4',
  employees: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  password: 'M12 15v2 M7 10V7a5 5 0 0 1 10 0v3 M5 10h14v11H5z',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
}

const formatDate = (value) => {
  if (!value) return '—'
  const date = new Date(String(value).replace(' ', 'T'))
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('fr-FR')
}

export default function App() {
  // AUTHENTIFICATION
  const [authenticated, setAuthenticated] = useState(false)
  const [authChecking, setAuthChecking] = useState(true)
  const [authUser, setAuthUser] = useState(null)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [loginLoading, setLoginLoading] = useState(false)
  const [verificationMessage, setVerificationMessage] = useState('')
  const [resendingVerification, setResendingVerification] = useState(false)
  const [resetToken, setResetToken] = useState('')
  const [resetPassword, setResetPassword] = useState('')
  const [resetPasswordConfirmation, setResetPasswordConfirmation] = useState('')
  const [resetLoading, setResetLoading] = useState(false)

  // INSCRIPTION PUBLIQUE
  const [showRegister, setShowRegister] = useState(false)
  const [registerName, setRegisterName] = useState('')
  const [registerMerchant, setRegisterMerchant] = useState('')
  const [registerEmail, setRegisterEmail] = useState('')
  const [registerPassword, setRegisterPassword] = useState('')
  const [registerPasswordConfirmation, setRegisterPasswordConfirmation] =
    useState('')
  const [registerLoading, setRegisterLoading] = useState(false)
  const [registerError, setRegisterError] = useState('')
  const [registerSuccess, setRegisterSuccess] = useState('')

  // ADMINISTRATION
  const [adminNotifications, setAdminNotifications] = useState({
    pending_count: 0,
    recent: [],
  })
  const [registrations, setRegistrations] = useState([])
  const [registrationFilter, setRegistrationFilter] = useState('pending')
  const [adminLoading, setAdminLoading] = useState(false)
  const [processingRegistration, setProcessingRegistration] = useState(null)

  // EMPLOYÉS ET VALIDATIONS
  const [employees, setEmployees] = useState([])
  const [employeeOverview, setEmployeeOverview] = useState({
    total: 0,
    active: 0,
    inactive: 0,
    roles: [],
    recent: [],
  })
  const [approvalRequests, setApprovalRequests] = useState([])
  const [employeeForm, setEmployeeForm] = useState({
    name: '',
    email: '',
    phone: '',
    job_title: '',
    employee_role: 'Vendeur',
    password: '',
  })

  // NAVIGATION ET DONNÉES
  const [tab, setTab] = useState('dashboard')
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth > 900)
  const [theme, setTheme] = useState(() => localStorage.getItem('ministock-theme') || 'light')
  const [globalSearch, setGlobalSearch] = useState('')
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const [dashboardPeriod, setDashboardPeriod] = useState('today')
  const [products, setProducts] = useState([])
  const [trashedProducts, setTrashedProducts] = useState([])
  const [orders, setOrders] = useState([])
  const [categories, setCategories] = useState([])
  const [overview, setOverview] = useState({
    total_products: 0,
    stock_value: 0,
    sales_count: 0,
    revenue: 0,
    cost_of_goods_sold: 0,
    expenses: 0,
    profit: 0,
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
  const [paymentDraft, setPaymentDraft] = useState({})
  const [confirmId, setConfirmId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [customer, setCustomer] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerDueAt, setCustomerDueAt] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('Espèces')
  const [lines, setLines] = useState([
    { product_id: '', quantity: 1 },
  ])
  const [suppliers, setSuppliers] = useState([])
  const [supplies, setSupplies] = useState([])
  const [expenses, setExpenses] = useState([])
  const [cashAccounts, setCashAccounts] = useState([])
  const [cashTransactions, setCashTransactions] = useState([])
  const [financialSummary, setFinancialSummary] = useState({
    receivable: 0,
    debt: 0,
    cash_balance: 0,
  })
  const [reportSummary, setReportSummary] = useState({
    revenue: 0,
    cost_of_goods_sold: 0,
    expenses: 0,
    supplies: 0,
    profit: 0,
  })
  const [reportAnalytics, setReportAnalytics] = useState({
    expenses_by_category: [],
    financial_by_month: [],
  })
  const [expensePeriod, setExpensePeriod] = useState({ from: '', to: '' })
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('')
  const [editingExpenseId, setEditingExpenseId] = useState(null)
  const [managementSection, setManagementSection] = useState('overview')
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
  })
  const [supplyDraft, setSupplyDraft] = useState({
    supplier_id: '',
    reference: '',
    due_at: '',
    note: '',
    items: [{ product_id: '', quantity: 1, unit_cost: '' }],
  })
  const [expenseForm, setExpenseForm] = useState({
    title: '',
    category: 'Autres',
    amount: '',
    incurred_at: new Date().toISOString().slice(0, 10),
    note: '',
  })

  const isAdmin = authUser?.role === 'admin'
  const isOwner = ['merchant', 'admin'].includes(authUser?.role)

  useEffect(() => {
    localStorage.setItem('ministock-theme', theme)
  }, [theme])

  // VÉRIFICATION DE LA SESSION
  useEffect(() => {
    let active = true

    const checkSession = async () => {
      try {
        const response = await fetch(`${API}/auth/me`, {
          credentials: 'include',
          cache: 'no-store',
        })
        const data = await response.json()

        if (!active) return

        if (response.ok && data.authenticated) {
          setAuthUser(data.user)
          setAuthenticated(true)
        } else {
          setAuthenticated(false)
          setAuthUser(null)
        }
      } catch (err) {
        console.error('Erreur de vérification de session :', err)
        if (active) {
          setAuthenticated(false)
          setAuthUser(null)
        }
      } finally {
        if (active) setAuthChecking(false)
      }
    }

    checkSession()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('verify')
    if (!token) return

    let active = true
    setVerificationMessage('Vérification de l’adresse e-mail...')

    fetch(`${API}/auth/verify-email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
      credentials: 'include',
      cache: 'no-store',
    })
      .then(async (response) => ({
        response,
        data: await response.json(),
      }))
      .then(({ response, data }) => {
        if (!active) return
        setVerificationMessage(
          response.ok
            ? data.message
            : data.error || 'Impossible de vérifier l’adresse e-mail.'
        )
        window.history.replaceState({}, '', window.location.pathname)
      })
      .catch(() => {
        if (active) {
          setVerificationMessage('Impossible de joindre le serveur de vérification.')
        }
      })

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('reset')
    if (token) setResetToken(token)
  }, [])

  // CONNEXION
  const handleLogin = async (event) => {
    event.preventDefault()
    setLoginError('')
    setLoginLoading(true)

    try {
      const response = await fetch(`${API}/auth/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Identifiants incorrects.')
      }

      setAuthUser(data.user)
      setAuthenticated(true)
      setLoginPassword('')
      setLoginError('')
    } catch (err) {
      setLoginError(
        err.message || "Impossible de se connecter au serveur."
      )
    } finally {
      setLoginLoading(false)
    }
  }

  const handleResendVerification = async () => {
    if (!loginEmail.trim()) {
      setLoginError('Saisis ton adresse e-mail avant de renvoyer le lien.')
      return
    }

    setResendingVerification(true)
    setLoginError('')

    try {
      const response = await fetch(`${API}/auth/resend-verification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ email: loginEmail.trim() }),
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Impossible de renvoyer le lien.')
      }

      setVerificationMessage(data.message)
    } catch (err) {
      setLoginError(err.message || 'Impossible de renvoyer le lien.')
    } finally {
      setResendingVerification(false)
    }
  }

  const handleForgotPassword = async () => {
    if (!loginEmail.trim()) {
      setLoginError('Saisis ton adresse e-mail pour demander un lien.')
      return
    }

    try {
      const response = await fetch(`${API}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ email: loginEmail.trim() }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible d’envoyer la demande.')
      setVerificationMessage(data.message)
    } catch (err) {
      setLoginError(err.message || 'Impossible d’envoyer la demande.')
    }
  }

  const handleResetPassword = async (event) => {
    event.preventDefault()
    setResetLoading(true)
    setLoginError('')

    try {
      const response = await fetch(`${API}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({
          token: resetToken,
          password: resetPassword,
          password_confirmation: resetPasswordConfirmation,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de réinitialiser le mot de passe.')

      setVerificationMessage(data.message)
      setResetToken('')
      setResetPassword('')
      setResetPasswordConfirmation('')
      window.history.replaceState({}, '', window.location.pathname)
    } catch (err) {
      setLoginError(err.message || 'Impossible de réinitialiser le mot de passe.')
    } finally {
      setResetLoading(false)
    }
  }

  // INSCRIPTION D'UN NOUVEAU COMMERÇANT
  const handleRegister = async (event) => {
    event.preventDefault()
    setRegisterError('')
    setRegisterSuccess('')
    setRegisterLoading(true)

    try {
      const response = await fetch(`${API}/auth/register`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: registerName.trim(),
          merchant_name: registerMerchant.trim(),
          email: registerEmail.trim(),
          password: registerPassword,
            password_confirmation: registerPasswordConfirmation,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || "Impossible d'envoyer la demande.")
      }

      setRegisterSuccess(
        data.message ||
        "Demande envoyée. Attends l'approbation de l'administrateur."
      )
      setRegisterName('')
      setRegisterMerchant('')
      setRegisterEmail('')
      setRegisterPassword('')
      setRegisterPasswordConfirmation('')
    } catch (err) {
      setRegisterError(err.message || "Erreur lors de l'inscription.")
    } finally {
      setRegisterLoading(false)
    }
  }

  // DÉCONNEXION
  const handleLogout = async () => {
    const confirmed = window.confirm(
      'Voulez-vous vraiment vous déconnecter ?'
    )
    if (!confirmed) return

    try {
      const response = await fetch(`${API}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
      })
      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Erreur de déconnexion.')
      }

      setAuthenticated(false)
      setAuthUser(null)
      setProducts([])
      setOrders([])
      setCategories([])
      setTrashedProducts([])
      setAdminNotifications({ pending_count: 0, recent: [] })
      setRegistrations([])
      setError('')
      setMessage('')
      setNotice('')
      setTab('dashboard')
      setLoginPassword('')
    } catch (err) {
      setMessage(err.message || 'Impossible de se déconnecter.')
    }
  }

  const handleChangePassword = async () => {
    const currentPassword = window.prompt('Mot de passe actuel')
    if (!currentPassword) return
    const password = window.prompt('Nouveau mot de passe (12 caractères minimum)')
    if (!password) return
    const passwordConfirmation = window.prompt('Confirmer le nouveau mot de passe')
    if (!passwordConfirmation) return

    try {
      const response = await fetch(`${API}/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({
          current_password: currentPassword,
          password,
          password_confirmation: passwordConfirmation,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de modifier le mot de passe.')
      setNotice(data.message)
    } catch (err) {
      setError(err.message || 'Impossible de modifier le mot de passe.')
    }
  }

  const saveEmployee = async (event) => {
    event.preventDefault()
    try {
      const response = await fetch(`${API}/employees`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...employeeForm,
          name: employeeForm.name.trim(),
          email: employeeForm.email.trim(),
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de créer l’employé.')
      setEmployeeForm({
        name: '',
        email: '',
        phone: '',
        job_title: '',
        employee_role: 'Vendeur',
        password: '',
      })
      setNotice('Employé créé.')
      await loadEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const updateEmployeeStatus = async (employee, status) => {
    const action = status === 'approved' ? 'activer' : 'désactiver'
    if (!window.confirm(`Voulez-vous ${action} le compte de ${employee.name} ?`)) return
    try {
      const response = await fetch(`${API}/employees/${employee.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de modifier le compte.')
      setNotice(status === 'approved' ? 'Compte activé.' : 'Compte désactivé.')
      await loadEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const resetEmployeePassword = async (employee) => {
    const password = window.prompt(`Nouveau mot de passe pour ${employee.name} (12 caractères minimum)`)
    if (!password) return
    try {
      const response = await fetch(`${API}/employees/${employee.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ password }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de réinitialiser l’accès.')
      setNotice(data.message)
    } catch (err) {
      setError(err.message)
    }
  }

  const decideApproval = async (request, status) => {
    const comment = status === 'rejected'
      ? window.prompt('Motif du refus')
      : window.prompt('Commentaire facultatif')
    if (status === 'rejected' && !comment) return
    try {
      const response = await fetch(`${API}/approval-requests/${request.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ status, comment }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de traiter la demande.')
      setNotice(status === 'approved' ? 'Demande approuvée.' : 'Demande refusée.')
      await loadEmployees()
    } catch (err) {
      setError(err.message)
    }
  }

  const saveSupplier = async (event) => {
    event.preventDefault()
    try {
      const response = await fetch(`${API}/suppliers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(supplierForm),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible d’ajouter le fournisseur.')
      setSupplierForm({ name: '', phone: '', email: '', address: '' })
      setNotice('Fournisseur ajouté.')
      await loadBusiness()
    } catch (err) {
      setError(err.message)
    }
  }

  const deleteSupplier = async (id) => {
    if (!window.confirm('Archiver ce fournisseur ?')) return
    const response = await fetch(`${API}/suppliers/${id}`, {
      method: 'DELETE',
      credentials: 'include',
    })
    if (!response.ok) {
      setError('Impossible de supprimer le fournisseur.')
      return
    }
    setNotice('Fournisseur archivé.')
    await loadBusiness()
  }

  const addSupply = async (event) => {
    event.preventDefault()
    try {
      const payload = {
        ...supplyDraft,
        supplier_id: supplyDraft.supplier_id ? Number(supplyDraft.supplier_id) : null,
      }
      const response = await fetch(`${API}/supplies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible d’ajouter l’approvisionnement.')
      setSupplyDraft({
        supplier_id: '',
        reference: '',
        due_at: '',
        note: '',
        items: [{ product_id: '', quantity: 1, unit_cost: '' }],
      })
      setNotice('Approvisionnement enregistré et stock augmenté.')
      await loadAll()
      await loadBusiness()
    } catch (err) {
      setError(err.message)
    }
  }

  const saveExpense = async (event) => {
    event.preventDefault()
    try {
      const url = editingExpenseId
        ? `${API}/expenses/${editingExpenseId}`
        : `${API}/expenses`
      const response = await fetch(url, {
        method: editingExpenseId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(expenseForm),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible d’enregistrer la dépense.')
      setExpenseForm({
        title: '',
        category: 'Autres',
        amount: '',
        incurred_at: new Date().toISOString().slice(0, 10),
        note: '',
      })
      setEditingExpenseId(null)
      setNotice(editingExpenseId ? 'Dépense modifiée.' : 'Dépense enregistrée.')
      await loadBusiness()
    } catch (err) {
      setError(err.message)
    }
  }

  const editExpense = (expense) => {
    setEditingExpenseId(expense.id)
    setExpenseForm({
      title: expense.title,
      category: expense.category,
      amount: String(expense.amount),
      incurred_at: String(expense.incurred_at).slice(0, 10),
      note: expense.note || '',
    })
  }

  const deleteExpense = async (id) => {
    if (!window.confirm('Supprimer cette dépense ?')) return
    try {
      const response = await fetch(`${API}/expenses/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Impossible de supprimer la dépense.')
      if (editingExpenseId === id) {
        setEditingExpenseId(null)
        setExpenseForm({
          title: '',
          category: 'Autres',
          amount: '',
          incurred_at: new Date().toISOString().slice(0, 10),
          note: '',
        })
      }
      setNotice('Dépense supprimée.')
      await loadBusiness()
    } catch (err) {
      setError(err.message)
    }
  }

  // CHARGEMENT DES PRODUITS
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
      {
        credentials: 'include',
        cache: 'no-store',
      }
    )

    if (response.status === 401) {
      setAuthenticated(false)
      setAuthUser(null)
      throw new Error('Session expirée. Reconnecte-toi.')
    }
    if (!response.ok) {
      throw new Error('Impossible de charger les produits')
    }
    return response.json()
  }, [search, category])

  // CHARGEMENT GLOBAL
  const loadAll = useCallback(async () => {
    if (!authenticated) return

    setRefreshing(true)
    setMessage('')
    setNotice('')

    try {
      const [p, o, c, d, t] = await Promise.all([
        loadProducts(),

        fetch(`${API}/orders?t=${Date.now()}`, {
          credentials: 'include',
          cache: 'no-store',
        }).then((r) => {
          if (r.status === 401) {
            setAuthenticated(false)
            throw new Error('Session expirée.')
          }
          if (!r.ok) throw new Error('Erreur commandes')
          return r.json()
        }),

        fetch(`${API}/products/categories?t=${Date.now()}`, {
          credentials: 'include',
          cache: 'no-store',
        }).then((r) => {
          if (r.status === 401) {
            setAuthenticated(false)
            throw new Error('Session expirée.')
          }
          if (!r.ok) throw new Error('Erreur catégories')
          return r.json()
        }),

        fetch(`${API}/dashboard?t=${Date.now()}`, {
          credentials: 'include',
          cache: 'no-store',
        }).then((r) => {
          if (r.status === 401) {
            setAuthenticated(false)
            throw new Error('Session expirée.')
          }
          if (!r.ok) throw new Error('Erreur tableau de bord')
          return r.json()
        }),

        fetch(`${API}/products/trash?t=${Date.now()}`, {
          credentials: 'include',
          cache: 'no-store',
        }).then((r) => {
          if (r.status === 401) {
            setAuthenticated(false)
            throw new Error('Session expirée.')
          }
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

      if (err.message?.includes('Session expirée')) {
        setAuthenticated(false)
        setAuthUser(null)
        setError('Ta session a expiré. Reconnecte-toi.')
      } else {
        setError(
          "Impossible d'actualiser les données. Vérifie que le serveur est lancé."
        )
      }
    } finally {
      setRefreshing(false)
    }
  }, [authenticated, loadProducts])

  useEffect(() => {
    if (authenticated) loadAll()
  }, [authenticated, loadAll])

  const loadBusiness = useCallback(async () => {
    if (!authenticated) return
    const periodParams = new URLSearchParams()
    if (expensePeriod.from) periodParams.set('from', expensePeriod.from)
    if (expensePeriod.to) periodParams.set('to', expensePeriod.to)
    const expenseParams = new URLSearchParams(periodParams)
    if (expenseCategoryFilter) expenseParams.set('category', expenseCategoryFilter)
    const querySuffix = (params) => {
      params.set('t', String(Date.now()))
      return params.toString()
    }
    const [suppliersRes, suppliesRes, expensesRes, reportRes, analyticsRes, cashAccountsRes, cashTransactionsRes, financialSummaryRes] = await Promise.all([
      fetch(`${API}/suppliers?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/supplies?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/expenses?${querySuffix(expenseParams)}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/reports/summary?${querySuffix(new URLSearchParams(periodParams))}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/reports/analytics?${querySuffix(new URLSearchParams(periodParams))}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/cash/accounts?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/cash/transactions?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/financial/summary?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
    ])

    const responses = [suppliersRes, suppliesRes, expensesRes, reportRes, analyticsRes, cashAccountsRes, cashTransactionsRes, financialSummaryRes]
    if (responses.some((r) => r.status === 401)) {
      setAuthenticated(false)
      setAuthUser(null)
      return
    }

    if (responses.some((r) => !r.ok)) {
      throw new Error('Impossible de charger les données de gestion.')
    }

    setSuppliers(await suppliersRes.json())
    setSupplies(await suppliesRes.json())
    setExpenses(await expensesRes.json())
    setReportSummary(await reportRes.json())
    setReportAnalytics(await analyticsRes.json())
    setCashAccounts(await cashAccountsRes.json())
    setCashTransactions(await cashTransactionsRes.json())
    setFinancialSummary(await financialSummaryRes.json())
  }, [authenticated, expensePeriod.from, expensePeriod.to, expenseCategoryFilter])

  useEffect(() => {
    if (authenticated && tab === 'management') {
      loadBusiness().catch((err) => setError(err.message))
    }
  }, [authenticated, tab, loadBusiness])

  const loadEmployees = useCallback(async () => {
    if (!authenticated || !isOwner) return
    const [overviewRes, employeesRes, approvalsRes] = await Promise.all([
      fetch(`${API}/employees/overview?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/employees?t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
      fetch(`${API}/approval-requests?status=all&t=${Date.now()}`, { credentials: 'include', cache: 'no-store' }),
    ])
    const responses = [overviewRes, employeesRes, approvalsRes]
    if (responses.some((response) => response.status === 401)) {
      setAuthenticated(false)
      setAuthUser(null)
      return
    }
    if (responses.some((response) => !response.ok)) {
      throw new Error('Impossible de charger les données du personnel.')
    }
    setEmployeeOverview(await overviewRes.json())
    setEmployees((await employeesRes.json()).employees || [])
    setApprovalRequests((await approvalsRes.json()).requests || [])
  }, [authenticated, isOwner])

  useEffect(() => {
    if (authenticated && tab === 'employees') {
      loadEmployees().catch((err) => setError(err.message))
    }
  }, [authenticated, tab, loadEmployees])

  // RECHERCHE ET FILTRES
  useEffect(() => {
    if (!authenticated || tab !== 'products') return

    const timer = setTimeout(() => {
      loadProducts().then(setProducts).catch(() => {})
    }, 180)

    return () => clearTimeout(timer)
  }, [search, category, tab, authenticated, loadProducts])

  // CHARGEMENT DES NOTIFICATIONS ADMIN
  const loadAdminNotifications = useCallback(async () => {
    if (!authenticated || !isAdmin) return

    const response = await fetch(
      `${API}/admin/notifications?t=${Date.now()}`,
      {
        credentials: 'include',
        cache: 'no-store',
      }
    )

    const data = await response.json()

    if (!response.ok) {
      throw new Error(data.error || 'Impossible de charger les notifications.')
    }

    setAdminNotifications({
      pending_count: Number(data.pending_count || 0),
      recent: Array.isArray(data.recent) ? data.recent : [],
    })
  }, [authenticated, isAdmin])

  // CHARGEMENT DES INSCRIPTIONS ADMIN
  const loadRegistrations = useCallback(async () => {
    if (!authenticated || !isAdmin) return

    setAdminLoading(true)

    try {
      const response = await fetch(
        `${API}/admin/registrations?status=${encodeURIComponent(registrationFilter)}&t=${Date.now()}`,
        {
          credentials: 'include',
          cache: 'no-store',
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || 'Impossible de charger les inscriptions.')
      }

      setRegistrations(
        Array.isArray(data.registrations) ? data.registrations : []
      )
    } catch (err) {
      setMessage(err.message || 'Erreur de chargement des inscriptions.')
    } finally {
      setAdminLoading(false)
    }
  }, [authenticated, isAdmin, registrationFilter])

  // ACTUALISATION DES DONNÉES ADMIN
  const refreshAdmin = useCallback(async () => {
    if (!authenticated || !isAdmin) return

    try {
      await loadAdminNotifications()
      if (tab === 'admin') await loadRegistrations()
    } catch (err) {
      setMessage(err.message || 'Erreur de chargement administratif.')
    }
  }, [authenticated, isAdmin, tab, loadAdminNotifications, loadRegistrations])

  useEffect(() => {
    if (authenticated && isAdmin) {
      loadAdminNotifications().catch((err) => {
        console.error('Erreur notifications admin :', err)
      })
    }
  }, [authenticated, isAdmin, loadAdminNotifications])

  useEffect(() => {
    if (authenticated && isAdmin && tab === 'admin') {
      loadRegistrations()
    }
  }, [authenticated, isAdmin, tab, loadRegistrations])

  // APPROBATION OU REFUS D'UNE INSCRIPTION
  const handleRegistrationDecision = async (id, status) => {
    const action = status === 'approved' ? 'approuver' : 'refuser'
    const confirmed = window.confirm(
      `Voulez-vous vraiment ${action} cette demande ?`
    )
    if (!confirmed) return

    setProcessingRegistration(id)
    setMessage('')
    setNotice('')

    try {
      const response = await fetch(
        `${API}/admin/registrations/${id}`,
        {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status }),
          cache: 'no-store',
        }
      )

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || "Impossible de traiter la demande.")
      }

      setNotice(
        status === 'approved'
          ? 'Inscription approuvée.'
          : 'Inscription refusée.'
      )

      await loadRegistrations()
      await loadAdminNotifications()
    } catch (err) {
      setMessage(err.message || 'Erreur lors du traitement de la demande.')
    } finally {
      setProcessingRegistration(null)
    }
  }

  // APPELS API POUR LES MODIFICATIONS
  const call = async (url, method, body) => {
    try {
      const res = await fetch(`${API}${url}`, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store',
      })

      const data = res.status === 204 ? null : await res.json()

      if (res.status === 401) {
        setAuthenticated(false)
        setAuthUser(null)
        setNotice('')
        setMessage('Session expirée. Reconnecte-toi.')
        return { ok: false, data: null }
      }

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

  // AJOUT ET MODIFICATION DE PRODUIT
  const submitProduct = async (event) => {
    event.preventDefault()

    const body = {
      ...form,
      purchase_price: Number(form.purchase_price) || 0,
      price: Number(form.price) || 0,
      ...(editingId ? {} : { quantity: parseInt(form.quantity) || 0 }),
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
      min_stock: product.min_stock,
      image_url: product.image_url || '',
    })
  }

  const handleProductImage = (event) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!/^image\/(png|jpeg|webp)$/i.test(file.type)) {
      setMessage('Choisis une image PNG, JPEG ou WebP.')
      return
    }
    if (file.size > 4 * 1024 * 1024) {
      setMessage('L’image ne doit pas dépasser 4 Mo.')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      const image = new Image()
      image.onload = () => {
        const maxSize = 700
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(image.width * scale)
        canvas.height = Math.round(image.height * scale)
        const context = canvas.getContext('2d')
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        setForm((current) => ({
          ...current,
          image_url: canvas.toDataURL('image/jpeg', 0.82),
        }))
      }
      image.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }

  // MOUVEMENTS DE STOCK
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

  // SUPPRESSION LOGIQUE
  const remove = async (id) => {
    if (confirmId !== id) return setConfirmId(id)

    setConfirmId(null)
    const r = await call(`/products/${id}`, 'DELETE')

    if (r.ok) {
      await loadAll()
      setNotice('Produit déplacé dans la corbeille.')
    }
  }

  // RESTAURATION
  const restoreProduct = async (id) => {
    const r = await call(`/products/${id}/restore`, 'POST')

    if (r.ok) {
      await loadAll()
      setNotice('Produit restauré dans le catalogue.')
    }
  }

  // SUPPRESSION DÉFINITIVE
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

  // GESTION DES LIGNES DE COMMANDE
  const updateLine = (i, field, value) => {
    setLines(
      lines.map((line, index) =>
        index === i ? { ...line, [field]: value } : line
      )
    )
  }

  // CRÉATION DE COMMANDE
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

    if (items.some((item) =>
      !Number.isInteger(item.product_id) ||
      item.product_id <= 0 ||
      !Number.isInteger(item.quantity) ||
      item.quantity <= 0
    )) {
      return setMessage('Chaque ligne doit contenir un produit et une quantité entière positive.')
    }

    const r = await call('/orders', 'POST', {
      customer,
      customer_phone: customerPhone,
      due_at: customerDueAt,
      payment_method: paymentMethod,
      items,
    })

    if (r.ok) {
      const successMessage =
        `Vente n°${r.data.id} créée pour ${r.data.customer} : ${money(r.data.total)}`

      setCustomer('')
      setCustomerPhone('')
      setCustomerDueAt('')
      setPaymentMethod('Espèces')
      setLines([{ product_id: '', quantity: 1 }])

      await loadAll()
      setNotice(successMessage)
    }
  }

  // CHANGEMENT DU STATUT D'UNE COMMANDE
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

  const addPayment = async (orderId) => {
    const draft = paymentDraft[orderId] || {}
    const amount = Number(draft.amount)

    if (!Number.isFinite(amount) || amount <= 0) {
      return setMessage('Saisis un montant de versement positif.')
    }

    const r = await call(
      `/orders/${orderId}/payments`,
      'POST',
      {
        amount,
        payment_method: draft.payment_method || 'Espèces',
        note: draft.note || '',
      }
    )

    if (r.ok) {
      setPaymentDraft({
        ...paymentDraft,
        [orderId]: { amount: '', payment_method: 'Espèces', note: '' },
      })
      await loadAll()
      setNotice(`Versement enregistré pour la vente n°${orderId}.`)
    }
  }

  // CALCUL DU GRAPHIQUE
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
    () => Math.max(
      ...chartDays.map((item) => Number(item.revenue)),
      1
    ),
    [chartDays]
  )

  const weeklyRevenue = useMemo(
    () => chartDays.reduce(
      (total, item) => total + Number(item.revenue || 0),
      0
    ),
    [chartDays]
  )

  // ÉCRAN DE VÉRIFICATION DE SESSION
  if (authChecking) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}>
        <div className="panel" style={{ textAlign: 'center' }}>
          <h2>MiniStock</h2>
          <p>Vérification de la session...</p>
        </div>
      </div>
    )
  }

  // ÉCRAN DE CONNEXION ET D'INSCRIPTION
  if (!authenticated) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}>
        {resetToken ? (
          <form
            onSubmit={handleResetPassword}
            className="panel"
            style={{ width: '100%', maxWidth: '420px', padding: '32px', boxSizing: 'border-box' }}
          >
            <p className="eyebrow">RÉINITIALISATION</p>
            <h1 style={{ marginBottom: '8px' }}>Nouveau mot de passe</h1>
            {loginError && <p className="error" role="alert">{loginError}</p>}
            {verificationMessage && <p className="ok" role="status">{verificationMessage}</p>}

            <label htmlFor="reset-password" style={{ display: 'block', marginBottom: '8px' }}>
              Nouveau mot de passe
            </label>
            <input
              id="reset-password"
              type="password"
              minLength={12}
              autoComplete="new-password"
              required
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '18px' }}
            />

            <label htmlFor="reset-password-confirmation" style={{ display: 'block', marginBottom: '8px' }}>
              Confirmer le mot de passe
            </label>
            <input
              id="reset-password-confirmation"
              type="password"
              minLength={12}
              autoComplete="new-password"
              required
              value={resetPasswordConfirmation}
              onChange={(e) => setResetPasswordConfirmation(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '20px' }}
            />

            <button type="submit" className="primary" disabled={resetLoading} style={{ width: '100%' }}>
              {resetLoading ? 'Modification...' : 'Enregistrer le nouveau mot de passe'}
            </button>
          </form>
        ) : showRegister ? (
          <form
            onSubmit={handleRegister}
            className="panel"
            style={{
              width: '100%',
              maxWidth: '420px',
              padding: '32px',
              boxSizing: 'border-box',
            }}
          >
            <p className="eyebrow">NOUVEAU COMPTE</p>
            <h1 style={{ marginBottom: '8px' }}>Créer un compte</h1>
            <p className="sub" style={{ marginBottom: '24px' }}>
              Inscris ta boutique sur MiniStock.
            </p>

            {registerError && (
              <p className="error" role="alert">{registerError}</p>
            )}

            {registerSuccess && (
              <p className="ok" role="status">{registerSuccess}</p>
            )}

            <label htmlFor="register-name" style={{ display: 'block', marginBottom: '8px' }}>
              Nom complet
            </label>
            <input
              id="register-name"
              type="text"
              autoComplete="name"
              placeholder="Ton nom complet"
              required
              value={registerName}
              onChange={(e) => setRegisterName(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '18px' }}
            />

            <label htmlFor="register-merchant" style={{ display: 'block', marginBottom: '8px' }}>
              Nom de la boutique
            </label>
            <input
              id="register-merchant"
              type="text"
              placeholder="Nom de ta boutique"
              required
              value={registerMerchant}
              onChange={(e) => setRegisterMerchant(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '18px' }}
            />

            <label htmlFor="register-email" style={{ display: 'block', marginBottom: '8px' }}>
              Adresse e-mail
            </label>
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="toi@exemple.com"
              required
              value={registerEmail}
              onChange={(e) => setRegisterEmail(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '18px' }}
            />

            <label htmlFor="register-password" style={{ display: 'block', marginBottom: '8px' }}>
              Mot de passe
            </label>
            <input
              id="register-password"
              type="password"
              autoComplete="new-password"
              minLength={12}
              placeholder="12 caractères minimum"
              required
              value={registerPassword}
              onChange={(e) => setRegisterPassword(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '20px' }}
            />

            <label htmlFor="register-password-confirmation" style={{ display: 'block', marginBottom: '8px' }}>
              Confirmer le mot de passe
            </label>
            <input
              id="register-password-confirmation"
              type="password"
              autoComplete="new-password"
              minLength={12}
              placeholder="Répète le mot de passe"
              required
              value={registerPasswordConfirmation}
              onChange={(e) => setRegisterPasswordConfirmation(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '20px' }}
            />

            <button
              type="submit"
              className="primary"
              disabled={registerLoading}
              style={{ width: '100%' }}
            >
              {registerLoading ? 'Envoi en cours...' : 'Envoyer ma demande'}
            </button>

            <button
              type="button"
              className="secondary"
              style={{ width: '100%', marginTop: '12px' }}
              onClick={() => {
                setShowRegister(false)
                setRegisterError('')
                setRegisterSuccess('')
              }}
            >
              Retour à la connexion
            </button>
          </form>
        ) : (
          <form
            onSubmit={handleLogin}
            className="panel"
            style={{
              width: '100%',
              maxWidth: '420px',
              padding: '32px',
              boxSizing: 'border-box',
            }}
          >
            <p className="eyebrow">ESPACE SÉCURISÉ</p>
            <h1 style={{ marginBottom: '8px' }}>ministock</h1>
            <p className="sub" style={{ marginBottom: '24px' }}>
              Connecte-toi pour accéder à ton espace de gestion.
            </p>

            {loginError && (
              <p className="error" role="alert">{loginError}</p>
            )}
            {verificationMessage && (
              <p className="ok" role="status">{verificationMessage}</p>
            )}

            <label htmlFor="login-email" style={{ display: 'block', marginBottom: '8px' }}>
              Adresse e-mail
            </label>
            <input
              id="login-email"
              type="email"
              placeholder="admin@exemple.com"
              autoComplete="username"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '18px' }}
            />

            <label htmlFor="login-password" style={{ display: 'block', marginBottom: '8px' }}>
              Mot de passe
            </label>
            <input
              id="login-password"
              type="password"
              placeholder="Ton mot de passe"
              autoComplete="current-password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', marginBottom: '20px' }}
            />

            <button
              type="submit"
              className="primary"
              disabled={loginLoading}
              style={{ width: '100%' }}
            >
              {loginLoading ? 'Connexion...' : 'Se connecter'}
            </button>

            <button
              type="button"
              className="secondary"
              disabled={resendingVerification}
              onClick={handleResendVerification}
              style={{ width: '100%', marginTop: '12px' }}
            >
              {resendingVerification
                ? 'Envoi du lien...'
                : 'Renvoyer le lien de vérification'}
            </button>

            <button
              type="button"
              className="link-button"
              onClick={handleForgotPassword}
              style={{ width: '100%', marginTop: '10px' }}
            >
              Mot de passe oublié
            </button>

            <p className="sub" style={{ textAlign: 'center', marginTop: '20px' }}>
              Tu n'as pas encore de compte ?
            </p>

            <button
              type="button"
              className="secondary"
              style={{ width: '100%' }}
              onClick={() => {
                setShowRegister(true)
                setRegisterError('')
                setRegisterSuccess('')
              }}
            >
              Créer un compte commerçant
            </button>
          </form>
        )}
      </div>
    )
  }

  // APPLICATION PRINCIPALE
  const navigationItems = [
    ['dashboard', 'Dashboard', 'dashboard'],
    ['products', 'Produits', 'products'],
    ['orders', 'Ventes & commandes', 'orders'],
    ['management', 'Gestion financière', 'management'],
    ['trash', 'Corbeille', 'trash', trashedProducts.length],
    ...(isOwner
      ? [['employees', 'Employés & validations', 'employees', approvalRequests.filter((request) => request.status === 'pending').length]]
      : []),
    ...(isAdmin
      ? [['admin', 'Administration', 'admin', adminNotifications.pending_count]]
      : []),
  ]
  const profileInitials = authUser?.name
    ?.trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <div className={`app-shell theme-${theme}`}>
      <aside className={sidebarOpen ? 'sidebar open' : 'sidebar'}>
        <div className="sidebar-heading">
          <a
            className="brand"
            href="#dashboard"
            onClick={(event) => {
              event.preventDefault()
              setTab('dashboard')
              setConfirmId(null)
            }}
          >
            <span className="brand-mark">M</span>
            <span>
              <strong>MiniStock</strong>
              <small>Gestion commerciale</small>
            </span>
          </a>
          <button
            type="button"
            className="sidebar-toggle"
            aria-label={sidebarOpen ? 'Réduire le menu' : 'Ouvrir le menu'}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={navigationIcons.menu} />
            </svg>
          </button>
        </div>

        <div className="sidebar-content">
          <p className="sidebar-label">ESPACE DE TRAVAIL</p>
          <nav className="sidebar-nav" aria-label="Navigation principale">
            {navigationItems.map(([key, label, icon, count]) => (
              <button
                key={key}
                type="button"
                className={tab === key ? 'sidebar-link active' : 'sidebar-link'}
                aria-current={tab === key ? 'page' : undefined}
                onClick={() => {
                  setTab(key)
                  setConfirmId(null)
                  setSidebarOpen(false)
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={navigationIcons[icon]} />
                </svg>
                <span>{label}</span>
                {count > 0 && <span className="sidebar-badge">{count}</span>}
              </button>
            ))}
          </nav>

          <div className="sidebar-profile">
            <p className="sidebar-label">MON PROFIL</p>
            <div className="profile-menu">
              <button
                type="button"
                className="profile-identity profile-trigger"
                aria-expanded={profileMenuOpen}
                onClick={() => setProfileMenuOpen((open) => !open)}
              >
                <span className="profile-avatar">{profileInitials || 'M'}</span>
                <span className="profile-copy">
                  <strong>{authUser?.name}</strong>
                  <small>{authUser?.merchant_name}</small>
                  <small className="profile-role">
                    {isAdmin ? 'Administrateur' : 'Commerçant'}
                  </small>
                </span>
                <span className="profile-chevron">⌄</span>
              </button>
              {profileMenuOpen && (
                <div className="profile-dropdown">
                  <button type="button" onClick={() => setProfileMenuOpen(false)}>Mon profil</button>
                  <button type="button" onClick={() => setProfileMenuOpen(false)}>Ma boutique</button>
                  <button type="button" onClick={handleChangePassword}>Sécurité et accès</button>
                  <button type="button" onClick={() => setProfileMenuOpen(false)}>Préférences</button>
                  <button type="button" className="profile-dropdown-danger" onClick={handleLogout}>Déconnexion</button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="profile-action"
              onClick={handleChangePassword}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={navigationIcons.password} />
              </svg>
              Modifier le mot de passe
            </button>
            <button
              type="button"
              className="profile-action logout-action"
              onClick={handleLogout}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={navigationIcons.logout} />
              </svg>
              Déconnexion
            </button>
          </div>
        </div>
      </aside>

      <main className="app-content">
        <header className="topbar">
          <div className="topbar-title">
            <p className="eyebrow">CENTRE DE PILOTAGE</p>
            <h1>
              {tab === 'dashboard' ? 'Votre activité'
                : tab === 'products' ? 'Produits et stocks'
                : tab === 'orders' ? 'Ventes et commandes'
                : tab === 'management' ? 'Gestion financière'
                : tab === 'employees' ? 'Employés'
                : tab === 'admin' ? 'Administration'
                : tab === 'trash' ? 'Corbeille'
                : 'MiniStock'}
            </h1>
          </div>

          <div className="topbar-tools">
            <label className="global-search">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                value={globalSearch}
                onChange={(event) => setGlobalSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && globalSearch.trim()) {
                    setTab('products')
                    setSearch(globalSearch.trim())
                  }
                }}
                placeholder="Rechercher..."
                aria-label="Recherche globale"
              />
            </label>
            <button
              type="button"
              className="icon-button"
              aria-label={theme === 'light' ? 'Activer le thème sombre' : 'Activer le thème clair'}
              onClick={() => setTheme((current) => current === 'light' ? 'dark' : 'light')}
            >
              {theme === 'light' ? '☾' : '☀'}
            </button>
            <button type="button" className="icon-button notification-button" aria-label="Notifications">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {(adminNotifications.pending_count > 0 || approvalRequests.filter((request) => request.status === 'pending').length > 0) && (
                <span className="notification-dot" />
              )}
            </button>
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
          </div>
        </header>

      {error && <p className="error">{error}</p>}
      {message && <p className="msg">{message}</p>}
      {notice && <p className="ok">{notice}</p>}

      {/* ADMINISTRATION */}
      {tab === 'admin' && isAdmin && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">GESTION DES COMPTES</p>
              <h2>Administration</h2>
              <p className="sub">
                Demandes de création de comptes commerçants.
              </p>
            </div>

            <button
              type="button"
              className="secondary"
              onClick={refreshAdmin}
              disabled={adminLoading}
            >
              Actualiser
            </button>
          </div>

          <div className="metric-grid">
            <div className="metric orange">
              <span>Demandes en attente</span>
              <strong>{adminNotifications.pending_count}</strong>
              <small>Comptes à examiner</small>
            </div>
          </div>

          <div className="toolbar">
            <select
              value={registrationFilter}
              onChange={(e) => setRegistrationFilter(e.target.value)}
            >
              <option value="pending">En attente</option>
              <option value="approved">Approuvées</option>
              <option value="rejected">Refusées</option>
              <option value="all">Toutes les demandes</option>
            </select>
          </div>

          {adminLoading ? (
            <div className="panel">
              <p>Chargement des demandes...</p>
            </div>
          ) : registrations.length === 0 ? (
            <div className="panel">
              <p className="empty">Aucune demande dans cette catégorie.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Commerçant</th>
                    <th>Boutique</th>
                    <th>E-mail</th>
                    <th>Date de demande</th>
                    <th>Statut</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((registration) => (
                    <tr key={registration.id}>
                      <td><strong>{registration.name}</strong></td>
                      <td>{registration.merchant_name}</td>
                      <td>{registration.email}</td>
                      <td>{formatDate(registration.created_at)}</td>
                      <td>
                        <span className={`status ${registration.status}`}>
                          {registration.status === 'pending'
                            ? 'En attente'
                            : registration.status === 'approved'
                              ? 'Approuvée'
                              : 'Refusée'}
                        </span>
                      </td>
                      <td>
                        {registration.status === 'pending' ? (
                          <div className="actions">
                            <button
                              className="primary"
                              disabled={processingRegistration === registration.id}
                              onClick={() => handleRegistrationDecision(registration.id, 'approved')}
                            >
                              Approuver
                            </button>
                            <button
                              className="del"
                              disabled={processingRegistration === registration.id}
                              onClick={() => handleRegistrationDecision(registration.id, 'rejected')}
                            >
                              Refuser
                            </button>
                          </div>
                        ) : (
                          <span className="sub">Aucune action</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="panel" style={{ marginTop: '24px' }}>
            <h3>Demandes récentes</h3>
            {adminNotifications.recent.length === 0 ? (
              <p className="empty">Aucune demande récente.</p>
            ) : (
              adminNotifications.recent.map((item) => (
                <div className="alert-row" key={item.id}>
                  <span className="dot orange" />
                  <div>
                    <strong>{item.name}</strong>
                    <small>{item.merchant_name} · {item.email}</small>
                  </div>
                  <span className="sub">{formatDate(item.created_at)}</span>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {/* TABLEAU DE BORD */}
      {tab === 'dashboard' && (
        <section className="dashboard">
          <div className="section-heading">
            <div>
              <p className="eyebrow">APERÇU</p>
              <h2>Bonjour, voici votre activité</h2>
            </div>
            <div className="dashboard-period">
              {[['today', 'Aujourd’hui'], ['7days', '7 jours'], ['month', 'Mois']].map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className={dashboardPeriod === key ? 'active' : ''}
                  onClick={() => setDashboardPeriod(key)}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="secondary"
                disabled={refreshing}
                onClick={loadAll}
              >
                {refreshing ? 'Actualisation...' : 'Actualiser'}
              </button>
            </div>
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

          <div className="metric-grid financial-overview">
            <div className="metric green">
              <span>Chiffre d’affaires</span>
              <strong>{money(overview.revenue)}</strong>
              <small>ventes payées ou livrées</small>
            </div>
            <div className="metric purple">
              <span>Coût des ventes</span>
              <strong>{money(overview.cost_of_goods_sold)}</strong>
              <small>coût des marchandises vendues</small>
            </div>
            <div className="metric orange">
              <span>Dépenses de fonctionnement</span>
              <strong>{money(overview.expenses)}</strong>
              <small>hors achats de marchandises</small>
            </div>
            <div className="metric blue">
              <span>Bénéfice estimé</span>
              <strong>{money(overview.profit)}</strong>
              <small>CA − coût des ventes − dépenses</small>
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
                        height: `${Math.max(6, (Number(item.revenue) / chartMax) * 100)}%`,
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
                <button className="link-button" onClick={() => setTab('products')}>
                  Voir tout
                </button>
              </div>

              {products
                .filter((p) => p.quantity <= p.min_stock)
                .slice(0, 5)
                .map((p) => (
                  <div className="alert-row" key={p.id}>
                    <span className={p.quantity === 0 ? 'dot red' : 'dot orange'} />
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
                <p className="empty">Les meilleures ventes apparaîtront ici.</p>
              )}
            </div>
          </div>
        </section>
      )}

      {/* PRODUITS */}
      {tab === 'products' && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">CATALOGUE</p>
              <h2>{editingId ? 'Modifier un produit' : 'Gestion des produits'}</h2>
            </div>
          </div>

          <form className="product-form" onSubmit={submitProduct}>
            <input
              placeholder="Nom du produit"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <input
              placeholder="SKU / référence"
              value={form.sku}
              onChange={(e) => setForm({ ...form, sku: e.target.value })}
            />
            <input
              placeholder="Catégorie"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="Prix d’achat"
              value={form.purchase_price}
              onChange={(e) => setForm({ ...form, purchase_price: e.target.value })}
            />
            <input
              type="number"
              min="0"
              placeholder="Prix de vente"
              value={form.price}
              onChange={(e) => setForm({ ...form, price: e.target.value })}
            />
            {!editingId && (
              <input
                type="number"
                min="0"
                placeholder="Quantité initiale"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
              />
            )}
            <input
              type="number"
              min="0"
              placeholder="Seuil d’alerte"
              value={form.min_stock}
              onChange={(e) => setForm({ ...form, min_stock: e.target.value })}
            />
            <div className="product-image-field">
              {form.image_url ? (
                <img src={form.image_url} alt="Aperçu du produit" />
              ) : (
                <div className="product-image-placeholder">Image du produit</div>
              )}
              <label className="secondary product-image-upload">
                Choisir une image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleProductImage}
                />
              </label>
              {form.image_url && (
                <button
                  type="button"
                  className="del"
                  onClick={() => setForm({ ...form, image_url: '' })}
                >
                  Retirer
                </button>
              )}
            </div>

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
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Toutes les catégories</option>
              {categories.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
            <span className="result-count">{products.length} résultat(s)</span>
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
                    <td colSpan="7" className="empty">Aucun produit trouvé.</td>
                  </tr>
                )}
                {products.map((p) => (
                  <tr key={p.id} className={p.quantity <= p.min_stock ? 'low' : ''}>
                    <td>
                      <div className="product-cell">
                        {p.image_url ? (
                          <img className="product-thumbnail" src={p.image_url} alt="" />
                        ) : (
                          <div className="product-thumbnail product-thumbnail-empty">—</div>
                        )}
                        <div>
                          <strong>{p.name}</strong>
                          <small className="table-sub">{p.sku || 'Sans référence'}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="category-pill">{p.category || 'Général'}</span>
                    </td>
                    <td>{money(p.purchase_price)}</td>
                    <td>{money(p.price)}</td>
                    <td className="profit">
                      {money(Number(p.price) - Number(p.purchase_price))}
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
                          onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })}
                        />
                        <button onClick={() => move(p.id, 'IN')}>+ Entrée</button>
                        <button onClick={() => move(p.id, 'OUT')}>− Sortie</button>
                        <button className="secondary" onClick={() => startEdit(p)}>Modifier</button>
                        <button className="del" onClick={() => remove(p.id)}>
                          {confirmId === p.id ? 'Confirmer ?' : 'Supprimer'}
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

      {/* VENTES ET COMMANDES */}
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
            <input
              placeholder="Téléphone du client"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
            />
            <input
              type="date"
              value={customerDueAt}
              onChange={(e) => setCustomerDueAt(e.target.value)}
              title="Échéance de paiement"
            />
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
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
                  onChange={(e) => updateLine(i, 'product_id', e.target.value)}
                >
                  <option value="">Choisir un produit…</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id} disabled={p.quantity <= 0}>
                      {p.name} — {money(p.price)} (stock : {p.quantity})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  value={line.quantity}
                  onChange={(e) => updateLine(i, 'quantity', e.target.value)}
                />
                {lines.length > 1 && (
                  <button
                    type="button"
                    className="del"
                    onClick={() => setLines(lines.filter((_, index) => index !== i))}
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
                onClick={() => setLines([...lines, { product_id: '', quantity: 1 }])}
              >
                + Ajouter un produit
              </button>
              <button className="primary" type="submit">Enregistrer la vente</button>
            </div>
          </form>

          {orders.length === 0 && (
            <p className="empty">Aucune vente pour l’instant.</p>
          )}

          {orders.map((o) => (
            <div className="card" key={o.id}>
              <div className="card-head">
                <strong>Vente n°{o.id} — {o.customer}</strong>
                <span className="payment-pill">{o.payment_method || 'Non précisé'}</span>
                <span className={`status ${o.status}`}>{STATUS[o.status]}</span>
              </div>
              <ul>
                {o.items.map((item) => (
                  <li key={item.id}>
                    {item.product_name} × {item.quantity} ({money(item.unit_price)})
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
              <div className="payment-summary">
                <span>Déjà payé : <strong>{money(o.amount_paid || 0)}</strong></span>
                <span>Solde restant : <strong>{money(o.remaining ?? o.total)}</strong></span>
              </div>
              {o.remaining > 0 && o.status !== 'delivered' && o.status !== 'cancelled' && (
                <div className="payment-form">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Montant du versement"
                    value={paymentDraft[o.id]?.amount || ''}
                    onChange={(e) => setPaymentDraft({
                      ...paymentDraft,
                      [o.id]: {
                        ...paymentDraft[o.id],
                        amount: e.target.value,
                      },
                    })}
                  />
                  <select
                    value={paymentDraft[o.id]?.payment_method || 'Espèces'}
                    onChange={(e) => setPaymentDraft({
                      ...paymentDraft,
                      [o.id]: {
                        ...paymentDraft[o.id],
                        payment_method: e.target.value,
                      },
                    })}
                  >
                    <option>Espèces</option>
                    <option>Carte bancaire</option>
                    <option>Mobile Money</option>
                    <option>Virement</option>
                    <option>Autre</option>
                  </select>
                  <input
                    placeholder="Note (facultatif)"
                    value={paymentDraft[o.id]?.note || ''}
                    onChange={(e) => setPaymentDraft({
                      ...paymentDraft,
                      [o.id]: {
                        ...paymentDraft[o.id],
                        note: e.target.value,
                      },
                    })}
                  />
                  <button
                    type="button"
                    className="primary"
                    onClick={() => addPayment(o.id)}
                  >
                    Ajouter un versement
                  </button>
                </div>
              )}
              {(o.payments || []).length > 0 && (
                <div className="payment-history">
                  <strong>Historique des versements</strong>
                  {o.payments.map((payment) => (
                    <div className="payment-row" key={payment.id}>
                      <span>{formatDate(payment.created_at)}</span>
                      <strong>{money(payment.amount)}</strong>
                      <span>{payment.payment_method}</span>
                      {payment.note && <small>{payment.note}</small>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {/* FOURNISSEURS, APPROVISIONNEMENTS ET COMPTABILITÉ */}
      {tab === 'management' && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">GESTION AVANCÉE</p>
              <h2>Fournisseurs & comptabilité</h2>
              <p className="sub">Approvisionnements, dépenses et rentabilité de la boutique.</p>
            </div>
            <button type="button" className="secondary" onClick={loadBusiness}>
              Actualiser
            </button>
          </div>

          <div className="management-nav" aria-label="Sections de gestion financière">
            {[
              ['overview', 'Vue financière'],
              ['cash', 'Trésorerie'],
              ['suppliers', 'Fournisseurs & dettes'],
              ['expenses', 'Dépenses'],
              ['reports', 'Rapports'],
            ].map(([key, label]) => (
              <button
                type="button"
                key={key}
                className={managementSection === key ? 'management-nav-item active' : 'management-nav-item'}
                onClick={() => {
                  setManagementSection(key)
                  const target = document.getElementById(`financial-${key}`)
                  if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div id="financial-overview" className="metric-grid financial-grid">
            <div className="metric blue">
              <span>Trésorerie totale</span>
              <strong>{money(financialSummary.cash_balance)}</strong>
            </div>
            <div className="metric orange">
              <span>Créances clients</span>
              <strong>{money(financialSummary.receivable)}</strong>
            </div>
            <div className="metric purple">
              <span>Dettes fournisseurs</span>
              <strong>{money(financialSummary.debt)}</strong>
            </div>
          </div>

          <div className="metric-grid financial-grid">
            <div className="metric green">
              <span>Chiffre d’affaires</span>
              <strong>{money(reportSummary.revenue)}</strong>
            </div>
            <div className="metric purple">
              <span>Coût des marchandises vendues</span>
              <strong>{money(reportSummary.cost_of_goods_sold)}</strong>
            </div>
            <div className="metric orange">
              <span>Dépenses de fonctionnement</span>
              <strong>{money(reportSummary.expenses)}</strong>
            </div>
            <div className="metric blue">
              <span>Bénéfice estimé</span>
              <strong>{money(reportSummary.profit)}</strong>
            </div>
            <div className="metric blue">
              <span>Achats de marchandises</span>
              <strong>{money(reportSummary.supplies)}</strong>
              <small>approvisionnements, non déduits du bénéfice</small>
            </div>
          </div>
          <p className="sub financial-note">
            Le coût des ventes est calculé au coût moyen pondéré enregistré à chaque vente.
            Les anciens articles sont estimés avec le prix d’achat actuel disponible lors de la mise à jour.
          </p>

          <div id="financial-reports" className="management-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => window.open(`${API}/reports/export.csv`, '_blank', 'noopener')}
            >
              Exporter les dépenses CSV
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => window.open(`${API}/reports/print`, '_blank', 'noopener')}
            >
              Rapport PDF imprimable
            </button>
          </div>

          <div className="dashboard-columns management-columns">
            <div className="panel">
              <h3>Dépenses par catégorie</h3>
              {reportAnalytics.expenses_by_category.map((item) => (
                <div className="alert-row" key={item.category}>
                  <strong>{item.category}</strong>
                  <b>{money(item.total)}</b>
                </div>
              ))}
              {!reportAnalytics.expenses_by_category.length && (
                <p className="empty">Aucune dépense pour cette période.</p>
              )}
            </div>
            <div className="panel">
              <h3>Évolution et comparaison mensuelle</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Mois</th>
                      <th>CA</th>
                      <th>Coût des ventes</th>
                      <th>Dépenses</th>
                      <th>Bénéfice</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportAnalytics.financial_by_month.map((month) => (
                      <tr key={month.month}>
                        <td>{month.month}</td>
                        <td>{money(month.revenue)}</td>
                        <td>{money(month.cost_of_goods_sold)}</td>
                        <td>{money(month.expenses)}</td>
                        <td>{money(month.profit)}</td>
                      </tr>
                    ))}
                    {!reportAnalytics.financial_by_month.length && (
                      <tr><td colSpan="5" className="empty">Aucune donnée financière.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div id="financial-cash" className="dashboard-columns management-columns">
            <div className="panel">
              <h3>Comptes de trésorerie</h3>
              {cashAccounts.map((account) => (
                <div className="alert-row" key={account.id}>
                  <div>
                    <strong>{account.name}</strong>
                    <small>{account.kind}</small>
                  </div>
                  <b>{money(account.balance)}</b>
                </div>
              ))}
              {!cashAccounts.length && <p className="empty">Aucun compte de trésorerie.</p>}
              <h3>Derniers mouvements</h3>
              {cashTransactions.slice(0, 10).map((transaction) => (
                <div className="alert-row" key={transaction.id}>
                  <div>
                    <strong>{transaction.category}</strong>
                    <small>{transaction.account_name}</small>
                  </div>
                  <b>{transaction.direction === 'IN' ? '+' : '-'} {money(transaction.amount)}</b>
                </div>
              ))}
            </div>
            <div className="panel">
              <h3 id="financial-suppliers">Fournisseurs</h3>
              <form className="stacked-form" onSubmit={saveSupplier}>
                <input
                  placeholder="Nom du fournisseur"
                  value={supplierForm.name}
                  onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                  required
                />
                <input
                  placeholder="Téléphone"
                  value={supplierForm.phone}
                  onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                />
                <input
                  type="email"
                  placeholder="E-mail"
                  value={supplierForm.email}
                  onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })}
                />
                <input
                  placeholder="Adresse"
                  value={supplierForm.address}
                  onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })}
                />
                <button type="submit" className="primary">Ajouter</button>
              </form>
              {suppliers.map((supplier) => (
                <div className="alert-row" key={supplier.id}>
                  <div>
                    <strong>{supplier.name}</strong>
                    <small>{supplier.phone || supplier.email || supplier.address || 'Aucun contact'}</small>
                  </div>
                  <button type="button" className="del" onClick={() => deleteSupplier(supplier.id)}>
                    Archiver
                  </button>
                </div>
              ))}
              {!suppliers.length && <p className="empty">Aucun fournisseur.</p>}
            </div>

            <div className="panel">
              <h3>Nouvel approvisionnement</h3>
              <form className="stacked-form" onSubmit={addSupply}>
                <select
                  value={supplyDraft.supplier_id}
                  onChange={(e) => setSupplyDraft({ ...supplyDraft, supplier_id: e.target.value })}
                >
                  <option value="">Fournisseur (facultatif)</option>
                  {suppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                  ))}
                </select>
                <input
                  placeholder="Référence"
                  value={supplyDraft.reference}
                  onChange={(e) => setSupplyDraft({ ...supplyDraft, reference: e.target.value })}
                />
                <input
                  type="date"
                  value={supplyDraft.due_at}
                  onChange={(e) => setSupplyDraft({ ...supplyDraft, due_at: e.target.value })}
                  title="Échéance fournisseur"
                />
                {supplyDraft.items.map((item, index) => (
                  <div className="line" key={index}>
                    <select
                      value={item.product_id}
                      onChange={(e) => {
                        const items = supplyDraft.items.map((line, i) =>
                          i === index ? { ...line, product_id: e.target.value } : line
                        )
                        setSupplyDraft({ ...supplyDraft, items })
                      }}
                      required
                    >
                      <option value="">Produit</option>
                      {products.map((product) => (
                        <option key={product.id} value={product.id}>{product.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(e) => {
                        const items = supplyDraft.items.map((line, i) =>
                          i === index ? { ...line, quantity: Number(e.target.value) } : line
                        )
                        setSupplyDraft({ ...supplyDraft, items })
                      }}
                      required
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Coût unitaire"
                      value={item.unit_cost}
                      onChange={(e) => {
                        const items = supplyDraft.items.map((line, i) =>
                          i === index ? { ...line, unit_cost: e.target.value } : line
                        )
                        setSupplyDraft({ ...supplyDraft, items })
                      }}
                      required
                    />
                  </div>
                ))}
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setSupplyDraft({
                    ...supplyDraft,
                    items: [...supplyDraft.items, { product_id: '', quantity: 1, unit_cost: '' }],
                  })}
                >
                  Ajouter une ligne
                </button>
                <input
                  placeholder="Note"
                  value={supplyDraft.note}
                  onChange={(e) => setSupplyDraft({ ...supplyDraft, note: e.target.value })}
                />
                <button type="submit" className="primary">Enregistrer l’approvisionnement</button>
              </form>
              {supplies.map((supply) => (
                <div className="alert-row" key={supply.id}>
                  <div>
                    <strong>{supply.supplier_name || 'Fournisseur non spécifié'}</strong>
                    <small>
                      {supply.reference || formatDate(supply.created_at)}
                      {supply.due_at ? ` · Échéance ${formatDate(supply.due_at)}` : ''}
                      {` · Réglé ${money(supply.amount_paid || 0)}`}
                    </small>
                  </div>
                  <b>{money(Math.max(0, Number(supply.total_amount) - Number(supply.amount_paid || 0)))}</b>
                </div>
              ))}
            </div>
          </div>

          <div className="dashboard-columns management-columns">
            <div className="panel">
              <h3 id="financial-expenses">{editingExpenseId ? 'Modifier la dépense' : 'Dépenses de fonctionnement'}</h3>
              <p className="sub">Les achats destinés à la revente s’enregistrent séparément dans Approvisionnements.</p>
              <form className="stacked-form" onSubmit={saveExpense}>
                <input
                  placeholder="Libellé de la dépense"
                  value={expenseForm.title}
                  onChange={(e) => setExpenseForm({ ...expenseForm, title: e.target.value })}
                  required
                />
                <select
                  value={expenseForm.category}
                  onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                >
                  {EXPENSE_CATEGORIES.map((item) => (
                    <option key={item} value={item}>{item}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  placeholder="Montant"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                  required
                />
                <input
                  type="date"
                  value={expenseForm.incurred_at}
                  onChange={(e) => setExpenseForm({ ...expenseForm, incurred_at: e.target.value })}
                  required
                />
                <textarea
                  placeholder="Description complémentaire"
                  value={expenseForm.note}
                  onChange={(e) => setExpenseForm({ ...expenseForm, note: e.target.value })}
                />
                <button type="submit" className="primary">
                  {editingExpenseId ? 'Enregistrer les modifications' : 'Ajouter la dépense'}
                </button>
                {editingExpenseId && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setEditingExpenseId(null)
                      setExpenseForm({
                        title: '',
                        category: 'Autres',
                        amount: '',
                        incurred_at: new Date().toISOString().slice(0, 10),
                        note: '',
                      })
                    }}
                  >
                    Annuler
                  </button>
                )}
              </form>
            </div>

            <div className="panel">
              <h3>Historique des dépenses</h3>
              <div className="expense-filters">
                <label>
                  Du
                  <input
                    type="date"
                    value={expensePeriod.from}
                    onChange={(e) => setExpensePeriod({ ...expensePeriod, from: e.target.value })}
                  />
                </label>
                <label>
                  Au
                  <input
                    type="date"
                    value={expensePeriod.to}
                    onChange={(e) => setExpensePeriod({ ...expensePeriod, to: e.target.value })}
                  />
                </label>
                <label>
                  Catégorie
                  <select
                    value={expenseCategoryFilter}
                    onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                  >
                    <option value="">Toutes</option>
                    {EXPENSE_CATEGORIES.map((item) => (
                      <option key={item} value={item}>{item}</option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="sub">Vous pouvez renseigner une seule borne ou les deux.</p>
              <p className="expense-total">
                Total des dépenses affichées : {money(expenses.reduce((total, item) => total + Number(item.amount || 0), 0))}
              </p>
              {expenses.map((expense) => (
                <div className="alert-row" key={expense.id}>
                  <div>
                    <strong>{expense.title}</strong>
                    <small>
                      {expense.category} · {String(expense.incurred_at).slice(0, 10)}
                      {expense.note ? ` · ${expense.note}` : ''}
                    </small>
                  </div>
                  <b>{money(expense.amount)}</b>
                  <button type="button" className="secondary" onClick={() => editExpense(expense)}>
                    Modifier
                  </button>
                  <button type="button" className="del" onClick={() => deleteExpense(expense.id)}>
                    Supprimer
                  </button>
                </div>
              ))}
              {!expenses.length && <p className="empty">Aucune dépense enregistrée.</p>}
            </div>
          </div>
        </section>
      )}

      {/* EMPLOYÉS ET VALIDATIONS */}
      {tab === 'employees' && isOwner && (
        <section>
          <div className="section-heading">
            <div>
              <p className="eyebrow">ÉQUIPE DE LA BOUTIQUE</p>
              <h2>Employés & validations</h2>
              <p className="sub">Gérez les comptes, les rôles et les opérations sensibles.</p>
            </div>
            <button type="button" className="secondary" onClick={loadEmployees}>
              Actualiser
            </button>
          </div>

          <div className="metric-grid">
            <div className="metric blue"><span>Total employés</span><strong>{employeeOverview.total}</strong></div>
            <div className="metric green"><span>Comptes actifs</span><strong>{employeeOverview.active}</strong></div>
            <div className="metric orange"><span>Comptes désactivés</span><strong>{employeeOverview.inactive}</strong></div>
            <div className="metric purple">
              <span>Demandes en attente</span>
              <strong>{approvalRequests.filter((request) => request.status === 'pending').length}</strong>
            </div>
          </div>

          <div className="panel">
            <h3>Ajouter un employé</h3>
            <form onSubmit={saveEmployee} className="form-grid">
              <input
                required
                placeholder="Nom complet"
                value={employeeForm.name}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, name: event.target.value }))}
              />
              <input
                required
                type="email"
                placeholder="E-mail"
                value={employeeForm.email}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, email: event.target.value }))}
              />
              <input
                placeholder="Téléphone"
                value={employeeForm.phone}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, phone: event.target.value }))}
              />
              <input
                placeholder="Fonction"
                value={employeeForm.job_title}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, job_title: event.target.value }))}
              />
              <select
                value={employeeForm.employee_role}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, employee_role: event.target.value }))}
              >
                <option>Administrateur boutique</option>
                <option>Responsable</option>
                <option>Gestionnaire de stock</option>
                <option>Vendeur</option>
                <option>Caissier</option>
              </select>
              <input
                required
                type="password"
                minLength={12}
                placeholder="Mot de passe (12 caractères)"
                value={employeeForm.password}
                onChange={(event) => setEmployeeForm((value) => ({ ...value, password: event.target.value }))}
              />
              <button type="submit" className="primary">Créer le compte</button>
            </form>
          </div>

          <div className="panel">
            <h3>Liste du personnel</h3>
            {employees.map((employee) => (
              <div className="alert-row" key={employee.id}>
                <div>
                  <strong>{employee.name}</strong>
                  <small>
                    {employee.employee_role || 'Vendeur'} · {employee.job_title || 'Employé'} · {employee.email}
                    {employee.phone ? ` · ${employee.phone}` : ''}
                  </small>
                </div>
                <b>{employee.status === 'approved' ? 'Actif' : 'Désactivé'}</b>
                <button type="button" className="secondary" onClick={() => resetEmployeePassword(employee)}>
                  Réinitialiser
                </button>
                <button
                  type="button"
                  className={employee.status === 'approved' ? 'del' : 'secondary'}
                  onClick={() => updateEmployeeStatus(
                    employee,
                    employee.status === 'approved' ? 'rejected' : 'approved'
                  )}
                >
                  {employee.status === 'approved' ? 'Désactiver' : 'Activer'}
                </button>
              </div>
            ))}
            {!employees.length && <p className="empty">Aucun employé enregistré.</p>}
          </div>

          <div className="panel">
            <h3>Demandes de validation</h3>
            {approvalRequests.map((request) => (
              <div className="alert-row" key={request.id}>
                <div>
                  <strong>{request.operation_type}</strong>
                  <small>
                    Demandée par {request.requester_name} · {formatDate(request.created_at)}
                    {request.amount ? ` · ${money(request.amount)}` : ''}
                  </small>
                  <small>Motif : {request.reason}</small>
                </div>
                <b>{request.status}</b>
                {request.status === 'pending' && (
                  <>
                    <button type="button" className="secondary" onClick={() => decideApproval(request, 'approved')}>
                      Approuver
                    </button>
                    <button type="button" className="del" onClick={() => decideApproval(request, 'rejected')}>
                      Refuser
                    </button>
                  </>
                )}
              </div>
            ))}
            {!approvalRequests.length && <p className="empty">Aucune demande de validation.</p>}
          </div>

          <div className="panel">
            <h3>Activités récentes</h3>
            {(employeeOverview.recent || []).map((activity) => (
              <div className="alert-row" key={activity.id}>
                <div>
                  <strong>{activity.action}</strong>
                  <small>{activity.module} · {activity.employee_name || 'Employé'} · {formatDate(activity.created_at)}</small>
                </div>
              </div>
            ))}
            {!employeeOverview.recent?.length && <p className="empty">Aucune activité récente.</p>}
          </div>
        </section>
      )}

      {/* CORBEILLE */}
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
                      <td><strong>{p.name}</strong></td>
                      <td>{p.category || 'Général'}</td>
                      <td>{p.sku || 'Sans référence'}</td>
                      <td>{money(p.price)}</td>
                      <td>{formatDate(p.deleted_at)}</td>
                      <td>
                        <div className="actions">
                          <button className="primary" onClick={() => restoreProduct(p.id)}>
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
      </main>
    </div>
  )
}