import { useEffect, useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Check,
  GitCompare,
  Package,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'

import type { ComparisonResult, Product, StockStatus } from '@shared/types'
import { StatusPill } from '../components/StatusPill'
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  TableWrap,
  Td,
  Textarea,
  Th,
  cx,
} from '../components/ui'
import { api, ApiError } from '../lib/api'
import { money } from '../lib/format'
import { useApi } from '../lib/useApi'
import { useAuth } from '../lib/auth'
import { useToast } from '../lib/toast'

interface ProductForm {
  name: string
  brand: string
  category: string
  price: string
  ram: string
  processor: string
  storage: string
  description: string
  stockStatus: StockStatus
}

const EMPTY_FORM: ProductForm = {
  name: '',
  brand: '',
  category: 'Ultrabook',
  price: '',
  ram: '16GB',
  processor: '',
  storage: '512GB SSD',
  description: '',
  stockStatus: 'in_stock',
}

const CATEGORIES = ['All', 'Ultrabook', 'Business', 'Gaming', 'Convertible', 'Everyday']

export function ProductsPage() {
  const { can } = useAuth()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [sort, setSort] = useState('price_asc')
  const [maxPrice, setMaxPrice] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [comparison, setComparison] = useState<ComparisonResult | null>(null)
  const [detail, setDetail] = useState<Product | null>(null)
  const [editing, setEditing] = useState<Product | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM)
  const [deleting, setDeleting] = useState<Product | null>(null)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 280)
    return () => clearTimeout(timer)
  }, [search])

  const path = useMemo(() => {
    const params = new URLSearchParams()
    if (query) params.set('search', query)
    if (category !== 'All') params.set('category', category)
    if (sort) params.set('sort', sort)
    if (maxPrice && Number(maxPrice) > 0) params.set('maxPrice', maxPrice)
    const suffix = params.toString()
    return `/products${suffix ? `?${suffix}` : ''}`
  }, [query, category, sort, maxPrice])

  const { data, loading, error, reload } = useApi<{ products: Product[] }>(path)
  const products = data?.products ?? []
  const canWrite = can('products.write')
  const canDelete = can('products.delete')

  const toggle = (id: string) => {
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : current.length >= 5 ? current : [...current, id],
    )
  }

  const openCreate = () => {
    setForm(EMPTY_FORM)
    setFormError(null)
    setCreating(true)
  }

  const openEdit = (product: Product) => {
    setForm({
      name: product.name,
      brand: product.brand,
      category: product.category,
      price: String(product.price),
      ram: product.ram,
      processor: product.processor,
      storage: product.storage,
      description: product.description,
      stockStatus: product.stockStatus,
    })
    setFormError(null)
    setEditing(product)
  }

  const save = async () => {
    if (!form.name.trim() || !form.brand.trim() || !Number(form.price)) {
      setFormError('Name, brand and a positive price are required.')
      return
    }
    setBusy(true)
    setFormError(null)
    const body = {
      name: form.name.trim(),
      brand: form.brand.trim(),
      category: form.category,
      price: Number(form.price),
      ram: form.ram,
      processor: form.processor,
      storage: form.storage,
      description: form.description,
      stockStatus: form.stockStatus,
    }
    try {
      if (editing) {
        await api.put(`/products/${editing.id}`, body)
        toast.push('success', `${body.name} updated and verified.`)
      } else {
        await api.post('/products', body)
        toast.push('success', `${body.name} created and verified.`)
      }
      setCreating(false)
      setEditing(null)
      reload()
    } catch (caught) {
      setFormError(caught instanceof ApiError ? caught.message : 'Could not save the product.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!deleting) return
    setBusy(true)
    try {
      await api.delete(`/products/${deleting.id}`)
      toast.push('success', `${deleting.name} deleted and verified gone.`)
      setDeleting(null)
      setSelected((current) => current.filter((id) => id !== deleting.id))
      reload()
    } catch (caught) {
      toast.push('error', caught instanceof ApiError ? caught.message : 'Could not delete the product.')
    } finally {
      setBusy(false)
    }
  }

  const compare = async () => {
    if (selected.length < 2) {
      toast.push('info', 'Select at least two products to compare.')
      return
    }
    setBusy(true)
    try {
      const result = await api.get<{ comparison: ComparisonResult }>(`/products/compare?ids=${selected.join(',')}`)
      setComparison(result.comparison)
    } catch (caught) {
      toast.push('error', caught instanceof ApiError ? caught.message : 'Comparison failed.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="animate-fade-up space-y-5">
      <PageHeader
        eyebrow="Module"
        title="Products"
        description="The laptop catalog behind product intents: real records from the database, filtered and compared on demand."
        actions={
          canWrite ? (
            <Button icon={Plus} onClick={openCreate}>
              Add product
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, brand, processor or description…"
            className="pl-9"
            aria-label="Search products"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Category">
            {CATEGORIES.map((item) => (
              <option key={item} value={item}>
                {item === 'All' ? 'All categories' : item}
              </option>
            ))}
          </Select>
          <Select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort">
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
            <option value="name">Name A–Z</option>
          </Select>
          <div className="relative">
            <Input
              value={maxPrice}
              onChange={(event) => setMaxPrice(event.target.value.replace(/[^0-9]/g, ''))}
              placeholder="Max price"
              inputMode="numeric"
              className="w-[120px]"
              aria-label="Maximum price"
            />
          </div>
          {selected.length >= 2 ? (
            <Button variant="secondary" icon={GitCompare} loading={busy} onClick={() => void compare()}>
              Compare {selected.length}
            </Button>
          ) : null}
        </div>
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <p className="flex items-center gap-1.5 text-[11.5px] text-muted">
            <SlidersHorizontal size={12} className="text-faint" />
            {loading ? 'Querying the catalog…' : `${products.length} product${products.length === 1 ? '' : 's'}`}
            {query ? ` matching “${query}”` : ''}
          </p>
          <p className="flex items-center gap-1.5 text-[10.5px] text-faint">
            <ArrowUpDown size={11} />
            Select 2–5 to compare
          </p>
        </div>

        {loading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="skeleton h-11 rounded-lg" />
            ))}
          </div>
        ) : products.length ? (
          <TableWrap>
            <thead>
              <tr>
                <Th className="w-10" />
                <Th>Product</Th>
                <Th>Category</Th>
                <Th>Price</Th>
                <Th>RAM</Th>
                <Th>Processor</Th>
                <Th>Stock</Th>
                <Th className="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody>
              {products.map((product) => {
                const checked = selected.includes(product.id)
                return (
                  <tr key={product.id} className={cx('transition hover:bg-raised/60', checked && 'bg-accent-soft/40')}>
                    <Td>
                      <button
                        type="button"
                        onClick={() => toggle(product.id)}
                        aria-label={`Select ${product.name} for comparison`}
                        className={cx(
                          'flex size-4.5 items-center justify-center rounded border transition',
                          checked ? 'border-accent bg-accent text-[#08090d]' : 'border-line-strong text-transparent hover:border-accent/60',
                        )}
                      >
                        <Check size={11} strokeWidth={3} />
                      </button>
                    </Td>
                    <Td>
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-line bg-canvas-2 text-accent/80">
                          <Package size={14} strokeWidth={1.8} />
                        </span>
                        <button type="button" onClick={() => setDetail(product)} className="block text-left">
                          <span className="block font-medium text-ink hover:text-accent">{product.name}</span>
                          <span className="mt-0.5 block font-mono text-[10px] text-faint">{product.brand}</span>
                        </button>
                      </div>
                    </Td>
                    <Td>
                      <Badge tone="neutral">{product.category}</Badge>
                    </Td>
                    <Td className="font-medium text-ink">{money(product.price)}</Td>
                    <Td className="text-muted">{product.ram}</Td>
                    <Td className="max-w-[190px] truncate text-muted">{product.processor}</Td>
                    <Td>
                      <StatusPill status={product.stockStatus} />
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setDetail(product)}
                          className="rounded-md p-1.5 text-faint transition hover:bg-raised hover:text-ink"
                          aria-label={`View ${product.name}`}
                        >
                          <Package size={13} />
                        </button>
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() => openEdit(product)}
                            className="rounded-md p-1.5 text-faint transition hover:bg-raised hover:text-ink"
                            aria-label={`Edit ${product.name}`}
                          >
                            <Pencil size={13} />
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => setDeleting(product)}
                            className="rounded-md p-1.5 text-faint transition hover:bg-bad-soft hover:text-bad"
                            aria-label={`Delete ${product.name}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : null}
                      </div>
                    </Td>
                  </tr>
                )
              })}
            </tbody>
          </TableWrap>
        ) : (
          <EmptyState
            icon={Package}
            title="No products match those filters"
            description="Try a wider price bound or a different category. Records are read from the database, not a static list."
            action={canWrite ? <Button size="sm" icon={Plus} onClick={openCreate}>Add product</Button> : undefined}
          />
        )}
      </Card>

      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.name ?? 'Product'}
        description={detail ? `${detail.brand} · ${detail.category}` : undefined}
        footer={
          detail ? (
            <>
              <Button variant="ghost" onClick={() => setDetail(null)}>
                Close
              </Button>
              {canWrite ? (
                <Button icon={Pencil} onClick={() => { const product = detail; setDetail(null); if (product) openEdit(product) }}>
                  Edit product
                </Button>
              ) : null}
            </>
          ) : undefined
        }
      >
        {detail ? (
          <div className="space-y-4">
            <div className="relative overflow-hidden rounded-2xl border border-line bg-[radial-gradient(120%_120%_at_0%_0%,var(--color-accent-soft),transparent_55%)] p-4">
              <div className="flex flex-wrap items-center gap-4">
                <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl border border-accent-line bg-gradient-to-br from-accent/20 to-canvas-2 text-accent">
                  <Package size={24} strokeWidth={1.6} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="eyebrow">
                    {detail.brand} · {detail.category}
                  </p>
                  <p className="mt-0.5 font-display text-[26px] leading-tight text-ink">{detail.name}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2.5">
                    <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink">{money(detail.price)}</span>
                    <StatusPill status={detail.stockStatus} />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {[
                ['RAM', detail.ram],
                ['Storage', detail.storage],
                ['Processor', detail.processor],
                ['Category', detail.category],
                ['Stock', detail.stockStatus.replaceAll('_', ' ')],
                ['Product id', detail.id],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-line bg-canvas-2/70 px-3 py-2.5">
                  <p className="eyebrow text-[9px]">{label}</p>
                  <p className="mt-1 truncate text-[12px] text-ink">{value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-line bg-canvas-2/50 p-3.5">
              <p className="eyebrow">Description</p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-body">{detail.description}</p>
            </div>

            <p className="text-[10.5px] leading-relaxed text-faint">
              Read directly from the catalog record. The comparison module and intents use these same stored fields.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={creating || Boolean(editing)}
        onClose={() => {
          setCreating(false)
          setEditing(null)
        }}
        title={editing ? `Edit ${editing.name}` : 'Add product'}
        description="The backend validates the fields, writes the record and reads it back before confirming."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setCreating(false)
                setEditing(null)
              }}
            >
              Cancel
            </Button>
            <Button loading={busy} onClick={() => void save()}>
              {editing ? 'Save changes' : 'Create product'}
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" htmlFor="product-name" className="sm:col-span-2">
            <Input
              id="product-name"
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Dell XPS 15"
            />
          </Field>
          <Field label="Brand" htmlFor="product-brand">
            <Input
              id="product-brand"
              value={form.brand}
              onChange={(event) => setForm({ ...form, brand: event.target.value })}
              placeholder="Dell"
            />
          </Field>
          <Field label="Category" htmlFor="product-category">
            <Select
              id="product-category"
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            >
              {['Ultrabook', 'Business', 'Gaming', 'Convertible', 'Everyday'].map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Price (₹)" htmlFor="product-price">
            <Input
              id="product-price"
              value={form.price}
              onChange={(event) => setForm({ ...form, price: event.target.value.replace(/[^0-9]/g, '') })}
              inputMode="numeric"
              placeholder="142000"
            />
          </Field>
          <Field label="Stock status" htmlFor="product-stock">
            <Select
              id="product-stock"
              value={form.stockStatus}
              onChange={(event) => setForm({ ...form, stockStatus: event.target.value as StockStatus })}
            >
              <option value="in_stock">In stock</option>
              <option value="low_stock">Low stock</option>
              <option value="out_of_stock">Out of stock</option>
            </Select>
          </Field>
          <Field label="RAM" htmlFor="product-ram">
            <Input id="product-ram" value={form.ram} onChange={(event) => setForm({ ...form, ram: event.target.value })} />
          </Field>
          <Field label="Storage" htmlFor="product-storage">
            <Input
              id="product-storage"
              value={form.storage}
              onChange={(event) => setForm({ ...form, storage: event.target.value })}
            />
          </Field>
          <Field label="Processor" htmlFor="product-processor" className="sm:col-span-2">
            <Input
              id="product-processor"
              value={form.processor}
              onChange={(event) => setForm({ ...form, processor: event.target.value })}
              placeholder="Intel Core Ultra 7"
            />
          </Field>
          <Field label="Description" htmlFor="product-description" className="sm:col-span-2">
            <Textarea
              id="product-description"
              rows={3}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>
        </div>
        {formError ? (
          <p className="mt-3 rounded-lg border border-bad/25 bg-bad-soft px-3 py-2 text-[11.5px] text-bad">{formError}</p>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(comparison)}
        onClose={() => setComparison(null)}
        title="Product comparison"
        description="Built from the stored catalog records and verified against the requested ids."
        width="max-w-5xl"
        footer={<Button variant="ghost" onClick={() => setComparison(null)}>Close</Button>}
      >
        {comparison ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {comparison.products.map((product) => (
                <span
                  key={product.id}
                  className="inline-flex items-center gap-2 rounded-full border border-line bg-canvas-2 px-3 py-1 text-[11px] text-body"
                >
                  <span className="size-1.5 rounded-full bg-accent" />
                  {product.name}
                </span>
              ))}
            </div>

            {comparison.best.map((best) => (
              <div
                key={best.label}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-line bg-accent-soft px-3.5 py-2.5"
              >
                <Badge tone="accent">{best.label}</Badge>
                <p className="text-[12px] text-ink">
                  {best.productName} · <span className="font-semibold">{best.value}</span>
                </p>
              </div>
            ))}

            <div className="overflow-hidden rounded-xl border border-line">
              <div className="max-h-[min(56dvh,540px)] overflow-auto overscroll-contain">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr>
                      <Th className="sticky left-0 top-0 z-20 bg-raised">Attribute</Th>
                      {comparison.products.map((product) => (
                        <Th key={product.id} className="sticky top-0 z-10 min-w-[170px] bg-raised">
                          {product.name}
                        </Th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparison.rows.map((row) => (
                      <tr key={row.label} className="transition hover:bg-raised/60">
                        <Td className="sticky left-0 z-10 whitespace-nowrap bg-surface font-medium text-ink">
                          {row.label}
                        </Td>
                        {row.values.map((value, index) => (
                          <Td key={index} className="bg-surface/80">
                            {value}
                          </Td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-[10.5px] leading-relaxed text-faint">
              Prices, specs and stock are read from the stored catalog records for the selected ids.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete product"
        description="This is destructive and admin-only. The backend verifies that the record is gone afterwards."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button variant="danger" icon={Trash2} loading={busy} onClick={() => void remove()}>
              Delete permanently
            </Button>
          </>
        }
      >
        {deleting ? (
          <p className="text-[12.5px] leading-relaxed text-body">
            Remove <span className="font-medium text-ink">{deleting.name}</span> ({money(deleting.price)}) from the
            catalog? Existing payments keep their stored product name, so history stays readable.
          </p>
        ) : null}
      </Modal>
    </div>
  )
}
