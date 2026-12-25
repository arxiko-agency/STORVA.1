import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CategoryRecord,
  InventorySummary,
  ProductImage,
  ProductRecord,
  ProductStatus,
  StockStatusFilter,
} from '../../core/models/catalog.model';
import { AppStateService } from '../../core/services/app-state.service';
import { AiAssistantComponent } from './ai-assistant.component';
import { CatalogService } from '../../core/services/catalog.service';
import { NotificationService } from '../../core/services/notification.service';
import { LoadingSpinnerComponent } from '../../shared/components/loading-spinner/loading-spinner.component';
import { StatusBadgeComponent } from '../../shared/components/status-badge/status-badge.component';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-products',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    LoadingSpinnerComponent, AiAssistantComponent,
    StatusBadgeComponent,
  ],
  templateUrl: './products.component.html',
  styleUrl: './products.component.css',
})
export class ProductsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly catalog = inject(CatalogService);
  private readonly notifications = inject(NotificationService);
  readonly appState = inject(AppStateService);

  readonly activeTab = signal<'products' | 'categories'>('products');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly uploadingImages = signal(false);
  readonly error = signal<string | null>(null);

  readonly products = signal<ProductRecord[]>([]);
  readonly categories = signal<CategoryRecord[]>([]);
  readonly inventorySummary = signal<InventorySummary | null>(null);

  readonly searchTerm = signal('');
  readonly filterCategoryId = signal('');
  readonly filterStockStatus = signal<StockStatusFilter | ''>('');
  readonly page = signal(1);
  readonly totalPages = signal(1);
  readonly totalProducts = signal(0);

  readonly showProductForm = signal(false);
  readonly editingProduct = signal<ProductRecord | null>(null);
  readonly selectedCategoryIds = signal<string[]>([]);
  readonly formImages = signal<ProductImage[]>([]);

  readonly showCategoryForm = signal(false);
  readonly editingCategory = signal<CategoryRecord | null>(null);

  readonly productForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(160)]],
    sku: ['', [Validators.required, Validators.maxLength(64)]],
    description: ['', [Validators.maxLength(5000)]],
    price: [0, [Validators.required, Validators.min(0)]],
    salePrice: [null as number | null],
    imageUrlInput: [''],
    stockQuantity: [0, [Validators.required, Validators.min(0)]],
    lowStockThreshold: [5, [Validators.required, Validators.min(0)]],
    trackInventory: [true],
    isAvailable: [true],
    isActive: [true],
    status: ['active' as ProductStatus],
  });

  readonly categoryForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    imageUrl: [''],
    description: ['', [Validators.maxLength(500)]],
    isActive: [true],
    sortOrder: [0, [Validators.min(0)]],
  });

  ngOnInit(): void {
    if (this.appState.activeTenantSlug()) {
      this.loadAll();
    }
  }

  loadAll(): void {
    this.loading.set(true);
    this.error.set(null);

    this.catalog.listCategories().subscribe({
      next: (cats) => this.categories.set(cats),
      error: (err: Error) => this.error.set(err.message),
    });

    this.catalog.getInventorySummary().subscribe({
      next: (summary) => this.inventorySummary.set(summary),
      error: () => undefined,
    });

    this.catalog
      .listProducts({
        categoryId: this.filterCategoryId() || undefined,
        stockStatus: (this.filterStockStatus() || undefined) as StockStatusFilter | undefined,
        search: this.searchTerm().trim() || undefined,
        page: this.page(),
        limit: 12,
      })
      .subscribe({
        next: (result) => {
          this.products.set(result.items);
          this.totalPages.set(result.pagination.totalPages);
          this.totalProducts.set(result.pagination.total);
          this.loading.set(false);
        },
        error: (err: Error) => {
          this.error.set(err.message);
          this.loading.set(false);
        },
      });
  }

  applyFilters(): void {
    this.page.set(1);
    this.loadAll();
  }

  goToPage(nextPage: number): void {
    if (nextPage < 1 || nextPage > this.totalPages()) return;
    this.page.set(nextPage);
    this.loadAll();
  }

  openNewProduct(): void {
    this.editingProduct.set(null);
    this.selectedCategoryIds.set([]);
    this.formImages.set([]);
    this.productForm.reset({
      name: '',
      sku: '',
      description: '',
      price: 0,
      salePrice: null,
      imageUrlInput: '',
      stockQuantity: 0,
      lowStockThreshold: 5,
      trackInventory: true,
      isAvailable: true,
      isActive: true,
      status: 'active',
    });
    this.showProductForm.set(true);
  }

  openEditProduct(product: ProductRecord): void {
    this.editingProduct.set(product);
    this.selectedCategoryIds.set([...product.categoryIds]);
    this.formImages.set([...product.images]);
    this.productForm.reset({
      name: product.name,
      sku: product.sku,
      description: product.description ?? '',
      price: product.price,
      salePrice: product.salePrice ?? null,
      imageUrlInput: '',
      stockQuantity: product.stockQuantity,
      lowStockThreshold: product.lowStockThreshold,
      trackInventory: product.trackInventory,
      isAvailable: product.isAvailable,
      isActive: product.isActive,
      status: product.status,
    });
    this.showProductForm.set(true);
  }

  onFilesSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const fileList = input.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    this.uploadingImages.set(true);
    this.error.set(null);

    this.catalog.uploadProductImages(files).subscribe({
      next: (uploaded) => {
        this.formImages.update((prev) => [
          ...prev,
          ...uploaded.map((u, idx) => ({
            url: u.url,
            alt: u.originalName,
            isPrimary: prev.length === 0 && idx === 0,
          })),
        ]);
        this.uploadingImages.set(false);
        this.notifications.show(`Uploaded ${uploaded.length} image(s)`, 'success', 2000);
        input.value = '';
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.uploadingImages.set(false);
        input.value = '';
      },
    });
  }

  addImageUrl(): void {
    const url = this.productForm.controls.imageUrlInput.value.trim();
    if (!url) return;
    this.formImages.update((prev) => [...prev, { url, isPrimary: prev.length === 0 }]);
    this.productForm.controls.imageUrlInput.setValue('');
  }

  removeImage(index: number): void {
    this.formImages.update((prev) => prev.filter((_, idx) => idx !== index));
  }

  toggleCategorySelection(categoryId: string): void {
    this.selectedCategoryIds.update((list) =>
      list.includes(categoryId) ? list.filter((id) => id !== categoryId) : [...list, categoryId],
    );
  }

  saveProduct(): void {
    if (this.productForm.invalid) {
      this.productForm.markAllAsTouched();
      return;
    }

    const v = this.productForm.getRawValue();
    if (v.salePrice !== null && v.salePrice > v.price) {
      this.error.set('Sale price cannot exceed regular price');
      return;
    }

    const payload: Parameters<CatalogService['createProduct']>[0] & { expectedStockQuantity?: number } = {
      name: v.name.trim(),
      sku: v.sku.trim(),
      description: v.description.trim(),
      price: Number(v.price),
      salePrice: v.salePrice !== null && String(v.salePrice) !== '' ? Number(v.salePrice) : null,
      images: this.formImages(),
      categoryIds: this.selectedCategoryIds(),
      stockQuantity: Number(v.stockQuantity),
      lowStockThreshold: Number(v.lowStockThreshold),
      trackInventory: v.trackInventory,
      isAvailable: v.isAvailable,
      isActive: v.isActive,
      status: v.status,
    };

    this.saving.set(true);
    this.error.set(null);

    const editing = this.editingProduct();
    if (editing) {
      const restocked = v.trackInventory && editing.stockQuantity <= 0 && Number(v.stockQuantity) > 0;
      if (restocked && this.productForm.controls.isAvailable.pristine) payload.isAvailable = true;
      // Unchanged stock is not sent, so sales made while the form was open are kept.
      if (Number(v.stockQuantity) === editing.stockQuantity) delete payload.stockQuantity;
      else payload.expectedStockQuantity = editing.stockQuantity;
    }
    const op$ = editing
      ? this.catalog.updateProduct(editing.id, payload)
      : this.catalog.createProduct(payload);

    op$.subscribe({
      next: () => {
        this.saving.set(false);
        this.showProductForm.set(false);
        this.editingProduct.set(null);
        this.notifications.show(editing ? 'Product updated' : 'Product created', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.saving.set(false);
        if (editing) this.refreshEditing(editing);
      },
    });
  }

  /** After a failed save, compare the next one with the latest stock. Typed values stay. */
  private refreshEditing(editing: ProductRecord): void {
    this.catalog.listProducts({ search: editing.sku, limit: 100 }).subscribe({
      next: (result) => {
        const latest = result.items.find((p) => p.id === editing.id);
        if (!latest || this.editingProduct()?.id !== editing.id) return;
        this.editingProduct.set(latest);
        if (latest.stockQuantity !== editing.stockQuantity) {
          this.error.set(`Stock is now ${latest.stockQuantity}. Check your number and save again.`);
        }
      },
      error: () => undefined,
    });
  }

  toggleProductEnabled(product: ProductRecord): void {
    this.catalog.updateProductStatus(product.id, { isActive: !product.isActive }).subscribe({
      next: (updated) => {
        this.products.update((items) => items.map((p) => (p.id === updated.id ? updated : p)));
        this.notifications.show(
          `${updated.name} ${updated.isActive ? 'enabled' : 'disabled'}`,
          'success',
          2000,
        );
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  deleteProduct(product: ProductRecord): void {
    if (!window.confirm(`Delete ${product.name}?`)) return;
    this.catalog.deleteProduct(product.id).subscribe({
      next: () => {
        this.products.update((items) => items.filter((p) => p.id !== product.id));
        this.notifications.show('Product removed safely', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  openNewCategory(): void {
    this.editingCategory.set(null);
    this.categoryForm.reset({ name: '', imageUrl: '', description: '', isActive: true, sortOrder: 0 });
    this.showCategoryForm.set(true);
  }

  openEditCategory(cat: CategoryRecord): void {
    this.editingCategory.set(cat);
    this.categoryForm.reset({
      name: cat.name,
      imageUrl: cat.imageUrl ?? '',
      description: cat.description ?? '',
      isActive: cat.isActive,
      sortOrder: cat.sortOrder,
    });
    this.showCategoryForm.set(true);
  }

  saveCategory(): void {
    if (this.categoryForm.invalid) {
      this.categoryForm.markAllAsTouched();
      return;
    }

    const v = this.categoryForm.getRawValue();
    const payload = {
      name: v.name.trim(),
      imageUrl: v.imageUrl.trim() || undefined,
      description: v.description.trim(),
      isActive: v.isActive,
      sortOrder: Number(v.sortOrder),
    };

    this.saving.set(true);
    const editing = this.editingCategory();
    const op$ = editing
      ? this.catalog.updateCategory(editing.id, payload)
      : this.catalog.createCategory(payload);

    op$.subscribe({
      next: () => {
        this.saving.set(false);
        this.showCategoryForm.set(false);
        this.editingCategory.set(null);
        this.notifications.show(editing ? 'Category updated' : 'Category created', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => {
        this.error.set(err.message);
        this.saving.set(false);
      },
    });
  }

  deleteCategory(cat: CategoryRecord): void {
    if (!window.confirm(`Delete category ${cat.name}?`)) return;
    this.catalog.deleteCategory(cat.id).subscribe({
      next: () => {
        this.categories.update((items) => items.filter((c) => c.id !== cat.id));
        this.notifications.show('Category deleted', 'success', 2500);
        this.loadAll();
      },
      error: (err: Error) => this.notifications.show(err.message, 'error', 4000),
    });
  }

  categoryNames(ids: string[]): string {
    const mapById = new Map(this.categories().map((c) => [c.id, c.name]));
    return ids.map((id) => mapById.get(id)).filter(Boolean).join(', ') || 'Uncategorized';
  }
}
