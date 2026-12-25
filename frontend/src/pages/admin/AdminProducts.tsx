import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, X, Tag } from 'lucide-react';
import api from '../../api/client';
import { Product, Brand } from '../../types';

interface EditForm {
  name: string;
  flavor: string;
  weightGrams: string;
  piecesPerBox: string;
  boxesPerCarton: string;
  retailPrice: string;
  wholesalePrice: string;
  purchasePrice: string;
  uom: string;
  isActive: boolean;
}

export default function AdminProducts() {
  const qc = useQueryClient();

  // ── Brand form ───────────────────────────────────────────────
  const [showBrandForm, setShowBrandForm] = useState(false);
  const [brandForm, setBrandForm] = useState({ name: '', manufacturer: '' });
  const [brandError, setBrandError] = useState('');

  // ── Create form ──────────────────────────────────────────────
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    brandId: '', sku: '', name: '', flavor: '', weightGrams: '2.8',
    piecesPerBox: '100', boxesPerCarton: '12',
    retailPrice: '', wholesalePrice: '', purchasePrice: '', uom: 'Box',
  });
  const [createError, setCreateError] = useState('');

  // ── Edit modal ────────────────────────────────────────────────
  const [editProduct, setEditProduct] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState<EditForm>({
    name: '', flavor: '', weightGrams: '', piecesPerBox: '',
    boxesPerCarton: '', retailPrice: '', wholesalePrice: '', purchasePrice: '', uom: '', isActive: true,
  });
  const [editError, setEditError] = useState('');

  // ── Queries ───────────────────────────────────────────────────
  const { data: products, isLoading } = useQuery<Product[]>({
    queryKey: ['products'],
    queryFn: async () => (await api.get('/products')).data,
  });

  const { data: brands } = useQuery<Brand[]>({
    queryKey: ['brands'],
    queryFn: async () => (await api.get('/brands')).data,
  });

  // ── Mutations ─────────────────────────────────────────────────
  const createBrandMutation = useMutation({
    mutationFn: (data: any) => api.post('/brands', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['brands'] });
      setShowBrandForm(false);
      setBrandForm({ name: '', manufacturer: '' });
    },
    onError: (err: any) => setBrandError(err.response?.data?.error || 'Failed to create brand'),
  });

  const createMutation = useMutation({
    mutationFn: (data: any) => api.post('/products', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setShowForm(false);
      setForm({
        brandId: '', sku: '', name: '', flavor: '', weightGrams: '2.8',
        piecesPerBox: '100', boxesPerCarton: '12', retailPrice: '', wholesalePrice: '', purchasePrice: '', uom: 'Box',
      });
    },
    onError: (err: any) => setCreateError(err.response?.data?.error || 'Failed to create product'),
  });

  const updateProductMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      api.put(`/products/${id}`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products'] }),
    onError: (err: any) => setEditError(err.response?.data?.error || 'Failed to update product'),
  });

  const updateSkuMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      api.put(`/products/${id}/sku-config`, data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products'] }),
    onError: (err: any) => setEditError(err.response?.data?.error || 'Failed to update SKU config'),
  });

  const updatePricesMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) =>
      api.put(`/products/${id}/prices`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setEditProduct(null);
    },
    onError: (err: any) => setEditError(err.response?.data?.error || 'Failed to update prices'),
  });

  // ── Helpers ───────────────────────────────────────────────────
  const getTierPrice = (product: Product, tier: 'RETAIL' | 'WHOLESALE'): number =>
    product.skuConfig?.priceTiers?.find(t => t.tier === tier)?.price ?? 0;

  // ── Handlers ──────────────────────────────────────────────────
  const handleCreateBrand = (e: React.FormEvent) => {
    e.preventDefault();
    setBrandError('');
    createBrandMutation.mutate(brandForm);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError('');
    createMutation.mutate({
      ...form,
      weightGrams:    parseFloat(form.weightGrams),
      piecesPerBox:   parseInt(form.piecesPerBox),
      boxesPerCarton: parseInt(form.boxesPerCarton),
      retailPrice:    parseFloat(form.retailPrice),
      wholesalePrice: parseFloat(form.wholesalePrice),
      purchasePrice:  parseFloat(form.purchasePrice),
    });
  };

  const openEdit = (product: Product) => {
    setEditError('');
    setEditProduct(product);
    setEditForm({
      name:           product.name,
      flavor:         product.flavor ?? '',
      weightGrams:    String(product.weightGrams ?? ''),
      piecesPerBox:   String(product.skuConfig?.piecesPerBox ?? ''),
      boxesPerCarton: String(product.skuConfig?.boxesPerCarton ?? ''),
      retailPrice:    String(getTierPrice(product, 'RETAIL')),
      wholesalePrice: String(getTierPrice(product, 'WHOLESALE')),
      purchasePrice:  String(product.skuConfig?.purchasePrice ?? ''),
      uom:            product.skuConfig?.uom ?? 'Box',
      isActive:       product.isActive,
    });
  };

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editProduct) return;
    setEditError('');
    try {
      await updateProductMutation.mutateAsync({
        id: editProduct.id,
        data: {
          name:        editForm.name,
          flavor:      editForm.flavor,
          weightGrams: parseFloat(editForm.weightGrams) || undefined,
          isActive:    editForm.isActive,
        },
      });
      await updateSkuMutation.mutateAsync({
        id: editProduct.id,
        data: {
          piecesPerBox:   parseInt(editForm.piecesPerBox),
          boxesPerCarton: parseInt(editForm.boxesPerCarton),
          purchasePrice:  parseFloat(editForm.purchasePrice),
          uom:            editForm.uom,
        },
      });
      await updatePricesMutation.mutateAsync({
        id: editProduct.id,
        data: {
          retailPrice:    parseFloat(editForm.retailPrice),
          wholesalePrice: parseFloat(editForm.wholesalePrice),
        },
      });
    } catch {
      // errors handled in mutation onError
    }
  };

  const isSaving =
    updateProductMutation.isPending || updateSkuMutation.isPending || updatePricesMutation.isPending;

  // ── Render ────────────────────────────────────────────────────
  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
        <div>
          <h1>Products &amp; SKU</h1>
          <p className="text-sm text-gray-500 mt-0.5">Manage brands, products and configurations</p>
        </div>
        <button className="btn-primary shrink-0" onClick={() => { setShowForm(!showForm); setCreateError(''); }}>
          <Plus size={16} /> Add Product
        </button>
      </div>

      {/* Brands Section */}
      <div className="card">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Tag size={16} className="text-primary-600" />
            <h2 className="text-base font-semibold">Brands</h2>
            <span className="text-xs text-gray-400">({brands?.length ?? 0})</span>
          </div>
          <button
            className="btn-secondary text-sm"
            onClick={() => { setShowBrandForm(!showBrandForm); setBrandError(''); }}
          >
            <Plus size={14} /> Add Brand
          </button>
        </div>

        {showBrandForm && (
          <form onSubmit={handleCreateBrand} className="mb-4 p-3 bg-gray-50 rounded-lg border border-gray-200">
            {brandError && (
              <div className="mb-2 p-2 bg-red-50 border border-red-200 rounded text-red-600 text-sm">
                {brandError}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="label">Brand Name *</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. STIKA"
                  value={brandForm.name}
                  onChange={e => setBrandForm({ ...brandForm, name: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Manufacturer *</label>
                <input
                  className="input"
                  required
                  placeholder="e.g. Stika Foods PLC"
                  value={brandForm.manufacturer}
                  onChange={e => setBrandForm({ ...brandForm, manufacturer: e.target.value })}
                />
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <button type="submit" className="btn-primary text-sm" disabled={createBrandMutation.isPending}>
                {createBrandMutation.isPending ? 'Creating...' : 'Create Brand'}
              </button>
              <button type="button" className="btn-secondary text-sm" onClick={() => setShowBrandForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {brands && brands.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {brands.map(b => (
              <span key={b.id} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-50 border border-primary-200 text-primary-700 text-sm font-medium">
                {b.name}
                <span className="text-primary-400 text-xs font-normal">· {b.manufacturer}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-sm text-gray-400">No brands yet — add one above before creating products.</p>
        )}
      </div>

      {/* Create Form */}
      {showForm && (
        <div className="card">
          <h2 className="text-base font-semibold mb-4">New Product</h2>
          {createError && (
            <div className="mb-3 p-3 bg-red-50 border border-red-200 rounded text-red-600 text-sm">
              {createError}
            </div>
          )}
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Brand *</label>
              <select className="input" required value={form.brandId}
                onChange={e => setForm({ ...form, brandId: e.target.value })}>
                <option value="">Select Brand</option>
                {brands?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">SKU Code *</label>
              <input className="input" required value={form.sku}
                onChange={e => setForm({ ...form, sku: e.target.value })} placeholder="STIKA-XYZ-100" />
            </div>
            <div>
              <label className="label">Product Name *</label>
              <input className="input" required value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })} placeholder="STIKA Strawberry" />
            </div>
            <div>
              <label className="label">Flavor / Variant</label>
              <input className="input" value={form.flavor}
                onChange={e => setForm({ ...form, flavor: e.target.value })} placeholder="Strawberry" />
            </div>
            <div>
              <label className="label">Unit of Measure</label>
              <input className="input" value={form.uom}
                onChange={e => setForm({ ...form, uom: e.target.value })} placeholder="Box" />
            </div>
            <div className="sm:col-span-2 border-t pt-3">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">SKU Configuration</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="label">Pieces/Box *</label>
                  <input type="number" className="input" required value={form.piecesPerBox}
                    onChange={e => setForm({ ...form, piecesPerBox: e.target.value })} />
                </div>
                <div>
                  <label className="label">Boxes/Carton *</label>
                  <input type="number" className="input" required value={form.boxesPerCarton}
                    onChange={e => setForm({ ...form, boxesPerCarton: e.target.value })} />
                </div>
                <div>
                  <label className="label">Purchase Price (ETB) *</label>
                  <input type="number" step="0.01" className="input" required value={form.purchasePrice}
                    onChange={e => setForm({ ...form, purchasePrice: e.target.value })} />
                </div>
              </div>
            </div>
            <div className="sm:col-span-2 border-t pt-3">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Selling Prices</h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label">Retail Price (ETB) *</label>
                  <p className="text-xs text-gray-400 mb-1">RETAIL · MINIMARKET · SUPERMARKET</p>
                  <input type="number" step="0.01" className="input" required value={form.retailPrice}
                    onChange={e => setForm({ ...form, retailPrice: e.target.value })} />
                </div>
                <div>
                  <label className="label">Wholesale Price (ETB) *</label>
                  <p className="text-xs text-gray-400 mb-1">WHOLESALE</p>
                  <input type="number" step="0.01" className="input" required value={form.wholesalePrice}
                    onChange={e => setForm({ ...form, wholesalePrice: e.target.value })} />
                </div>
              </div>
            </div>
            <div className="sm:col-span-2 flex gap-3">
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Creating...' : 'Create Product'}
              </button>
              <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Products Table */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
        </div>
      ) : (
        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Flavor</th>
                <th>Brand</th>
                <th>Pieces/Box</th>
                <th>Boxes/Carton</th>
                <th>Retail Price</th>
                <th>Wholesale Price</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {products?.map(p => (
                <tr key={p.id}>
                  <td className="font-mono text-xs font-medium text-primary-700">{p.sku}</td>
                  <td className="font-medium">{p.name}</td>
                  <td>{p.flavor || '—'}</td>
                  <td>{p.brand?.name}</td>
                  <td className="text-center">{p.skuConfig?.piecesPerBox}</td>
                  <td className="text-center">{p.skuConfig?.boxesPerCarton}</td>
                  <td>ETB {getTierPrice(p, 'RETAIL')}</td>
                  <td>ETB {getTierPrice(p, 'WHOLESALE')}</td>
                  <td>
                    {p.isActive
                      ? <span className="badge badge-green">Active</span>
                      : <span className="badge badge-gray">Inactive</span>
                    }
                  </td>
                  <td>
                    <button
                      onClick={() => openEdit(p)}
                      className="p-1.5 rounded hover:bg-gray-100 text-gray-500 hover:text-primary-600 transition-colors"
                      title="Edit product"
                    >
                      <Pencil size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {products?.length === 0 && (
            <div className="text-center py-8 text-gray-400">No products yet</div>
          )}
        </div>
      )}

      {/* Edit Modal */}
      {editProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => !isSaving && setEditProduct(null)}
          />
          <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b">
              <div>
                <h2 className="text-base font-semibold">Edit Product</h2>
                <p className="text-xs text-gray-500 font-mono mt-0.5">{editProduct.sku}</p>
              </div>
              <button
                onClick={() => setEditProduct(null)}
                disabled={isSaving}
                className="p-1.5 rounded hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEdit} className="px-5 py-4 space-y-4">
              {editError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded text-red-600 text-sm">
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="label">Product Name *</label>
                  <input
                    className="input" required
                    value={editForm.name}
                    onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                  />
                </div>
                <div>
                  <label className="label">Flavor / Variant</label>
                  <input
                    className="input"
                    value={editForm.flavor}
                    onChange={e => setEditForm({ ...editForm, flavor: e.target.value })}
                    placeholder="—"
                  />
                </div>
                <div>
                  <label className="label">Unit of Measure</label>
                  <input
                    className="input"
                    value={editForm.uom}
                    onChange={e => setEditForm({ ...editForm, uom: e.target.value })}
                  />
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input
                    type="checkbox"
                    id="editIsActive"
                    checked={editForm.isActive}
                    onChange={e => setEditForm({ ...editForm, isActive: e.target.checked })}
                    className="h-4 w-4 rounded border-gray-300 text-primary-600 focus:ring-primary-500"
                  />
                  <label htmlFor="editIsActive" className="text-sm text-gray-700 select-none">
                    Active
                  </label>
                </div>
              </div>

              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">SKU Configuration</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Pieces/Box *</label>
                    <input type="number" className="input" required
                      value={editForm.piecesPerBox}
                      onChange={e => setEditForm({ ...editForm, piecesPerBox: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Boxes/Carton *</label>
                    <input type="number" className="input" required
                      value={editForm.boxesPerCarton}
                      onChange={e => setEditForm({ ...editForm, boxesPerCarton: e.target.value })}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="label">Purchase Price (ETB) *</label>
                    <input type="number" step="0.01" className="input" required
                      value={editForm.purchasePrice}
                      onChange={e => setEditForm({ ...editForm, purchasePrice: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="border-t pt-4">
                <h3 className="text-sm font-semibold text-gray-700 mb-3">Selling Prices</h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label">Retail Price (ETB) *</label>
                    <p className="text-xs text-gray-400 mb-1">RETAIL · MINIMARKET · SUPERMARKET</p>
                    <input type="number" step="0.01" className="input" required
                      value={editForm.retailPrice}
                      onChange={e => setEditForm({ ...editForm, retailPrice: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="label">Wholesale Price (ETB) *</label>
                    <p className="text-xs text-gray-400 mb-1">WHOLESALE</p>
                    <input type="number" step="0.01" className="input" required
                      value={editForm.wholesalePrice}
                      onChange={e => setEditForm({ ...editForm, wholesalePrice: e.target.value })}
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-3 pt-1">
                <button type="submit" className="btn-primary" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
                <button type="button" className="btn-secondary"
                  onClick={() => setEditProduct(null)} disabled={isSaving}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}