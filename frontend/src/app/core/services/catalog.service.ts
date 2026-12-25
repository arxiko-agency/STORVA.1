import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiSuccessResponse } from '../models/api-response.model';
import {
  CategoryRecord,
  CreateCategoryPayload,
  CreateProductPayload,
  InventorySummary,
  PaginatedProducts,
  ProductRecord,
  ProductStatus,
  StockStatusFilter,
  UploadedImage,
} from '../models/catalog.model';
import { ApiService } from './api.service';

@Injectable({
  providedIn: 'root',
})
export class CatalogService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  listCategories(): Observable<CategoryRecord[]> {
    return this.api.get<CategoryRecord[]>('/categories').pipe(map((res) => res.data));
  }

  createCategory(payload: CreateCategoryPayload): Observable<CategoryRecord> {
    return this.api.post<CategoryRecord>('/categories', payload).pipe(map((res) => res.data));
  }

  updateCategory(
    categoryId: string,
    payload: Partial<CreateCategoryPayload>,
  ): Observable<CategoryRecord> {
    return this.api
      .patch<CategoryRecord>(`/categories/${categoryId}`, payload)
      .pipe(map((res) => res.data));
  }

  deleteCategory(categoryId: string): Observable<{ deletedId: string }> {
    return this.api
      .delete<{ deletedId: string }>(`/categories/${categoryId}`)
      .pipe(map((res) => res.data));
  }

  listProducts(filters?: {
    categoryId?: string;
    status?: ProductStatus;
    stockStatus?: StockStatusFilter;
    search?: string;
    page?: number;
    limit?: number;
  }): Observable<PaginatedProducts> {
    const params: Record<string, string | number> = {};
    if (filters?.categoryId) params['categoryId'] = filters.categoryId;
    if (filters?.status) params['status'] = filters.status;
    if (filters?.stockStatus) params['stockStatus'] = filters.stockStatus;
    if (filters?.search) params['search'] = filters.search;
    if (filters?.page) params['page'] = filters.page;
    if (filters?.limit) params['limit'] = filters.limit;

    return this.api.get<PaginatedProducts>('/products', params).pipe(map((res) => res.data));
  }

  getInventorySummary(): Observable<InventorySummary> {
    return this.api
      .get<InventorySummary>('/products/inventory-summary')
      .pipe(map((res) => res.data));
  }

  uploadProductImages(files: File[]): Observable<UploadedImage[]> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('images', file);
    }
    return this.http
      .post<ApiSuccessResponse<UploadedImage[]>>(
        `${environment.apiBaseUrl}/uploads/product-images`,
        formData,
        { withCredentials: true },
      )
      .pipe(map((res) => res.data));
  }

  createProduct(payload: CreateProductPayload): Observable<ProductRecord> {
    return this.api.post<ProductRecord>('/products', payload).pipe(map((res) => res.data));
  }

  updateProduct(
    productId: string,
    payload: Partial<CreateProductPayload>,
  ): Observable<ProductRecord> {
    return this.api
      .patch<ProductRecord>(`/products/${productId}`, payload)
      .pipe(map((res) => res.data));
  }

  updateProductStatus(
    productId: string,
    payload: { isActive?: boolean; status?: ProductStatus },
  ): Observable<ProductRecord> {
    return this.api
      .patch<ProductRecord>(`/products/${productId}/status`, payload)
      .pipe(map((res) => res.data));
  }

  updateInventory(
    productId: string,
    payload: { stockQuantity?: number; lowStockThreshold?: number; isAvailable?: boolean },
  ): Observable<ProductRecord> {
    return this.api
      .patch<ProductRecord>(`/products/${productId}/inventory`, payload)
      .pipe(map((res) => res.data));
  }

  deleteProduct(productId: string): Observable<{ deletedId: string }> {
    return this.api
      .delete<{ deletedId: string }>(`/products/${productId}`)
      .pipe(map((res) => res.data));
  }
}
