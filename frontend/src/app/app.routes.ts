import { Routes } from '@angular/router';
import { authGuard, roleGuard } from './core/guards/auth.guard';
import { AppShellComponent } from './shared/layouts/app-shell/app-shell.component';

export const routes: Routes = [
  {
    path: 'login',
    title: 'STORVA · Sign in',
    loadComponent: () =>
      import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  { path: 'register', redirectTo: 'login' },
  {
    // Platform host only; store routes do not include it.
    path: 'auth/google',
    title: 'STORVA · Sign in',
    loadComponent: () =>
      import('./features/auth/google-handoff/google-handoff.component').then(
        (m) => m.GoogleHandoffComponent,
      ),
  },
  {
    path: 'privacy',
    title: 'STORVA · Privacy',
    data: { page: 'privacy' },
    loadComponent: () => import('./features/legal/legal.component').then((m) => m.LegalComponent),
  },
  {
    path: 'terms',
    title: 'STORVA · Terms',
    data: { page: 'terms' },
    loadComponent: () => import('./features/legal/legal.component').then((m) => m.LegalComponent),
  },
  {
    path: 'refunds',
    title: 'STORVA · Refunds',
    data: { page: 'refunds' },
    loadComponent: () => import('./features/legal/legal.component').then((m) => m.LegalComponent),
  },
  {
    path: 'contact',
    title: 'STORVA · Contact',
    data: { page: 'contact' },
    loadComponent: () => import('./features/legal/legal.component').then((m) => m.LegalComponent),
  },
  {
    path: 'shop/:slug/products/:productSlug',
    title: 'STORVA · Product',
    loadComponent: () =>
      import('./features/storefront/product-detail/product-detail.component').then(
        (m) => m.ProductDetailComponent,
      ),
  },
  {
    path: 'shop/:slug/checkout',
    title: 'STORVA · Checkout',
    loadComponent: () =>
      import('./features/storefront/checkout/checkout.component').then(
        (m) => m.CheckoutComponent,
      ),
  },
  {
    path: 'shop/:slug/orders',
    title: 'STORVA · Your Orders',
    loadComponent: () =>
      import('./features/storefront/customer-orders/customer-orders.component').then(
        (m) => m.CustomerOrdersComponent,
      ),
  },
  {
    path: 'shop/:slug',
    title: 'STORVA · Storefront',
    loadComponent: () =>
      import('./features/storefront/storefront.component').then((m) => m.StorefrontComponent),
  },
  {
    path: '',
    pathMatch: 'full',
    title: 'STORVA — Launch & Run Your Online Store | 0% Transaction Fee',
    loadComponent: () =>
      import('./features/landing/landing.component').then((m) => m.LandingComponent),
  },
  {
    path: '',
    component: AppShellComponent,
    children: [
      {
        path: 'start',
        title: 'STORVA · Choose your business',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/business-select/business-select.component').then((m) => m.BusinessSelectComponent),
      },
      {
        path: 'qr-menu-demo',
        title: 'STORVA · QR Menu demo',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/qr-menu-demo/qr-menu-demo.component').then((m) => m.QrMenuDemoComponent),
      },
      {
        path: 'dashboard',
        title: 'STORVA · Dashboard',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'stores',
        title: 'STORVA · Stores',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/stores/stores.component').then((m) => m.StoresComponent),
      },
      {
        path: 'products',
        title: 'STORVA · Products & Inventory',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/products/products.component').then((m) => m.ProductsComponent),
      },
      {
        path: 'orders',
        title: 'STORVA · Orders',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/orders/orders.component').then((m) => m.OrdersComponent),
      },
      {
        path: 'notifications',
        title: 'STORVA · Notifications',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/notifications/notifications.component').then(
            (m) => m.NotificationsComponent,
          ),
      },
      {
        path: 'customers',
        title: 'STORVA · Customers',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/customers/customers.component').then((m) => m.CustomersComponent),
      },
      {
        path: 'admin',
        title: 'STORVA · Super Admin',
        canActivate: [roleGuard('super_admin')],
        loadComponent: () =>
          import('./features/admin/admin.component').then((m) => m.AdminComponent),
      },
      {
        path: 'coupons',
        title: 'STORVA · Coupons',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/coupons/coupons.component').then((m) => m.CouponsComponent),
      },
      {
        path: 'reviews',
        title: 'STORVA · Reviews',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/reviews/reviews.component').then((m) => m.ReviewsComponent),
      },
      {
        path: 'analytics',
        title: 'STORVA · Analytics',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/analytics/analytics.component').then((m) => m.AnalyticsComponent),
      },
      {
        path: 'marketing',
        title: 'STORVA · Marketing',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/marketing/marketing.component').then((m) => m.MarketingComponent),
      },
      {
        path: 'ai-studio',
        title: 'STORVA · AI Studio',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/ai-studio/ai-studio.component').then((m) => m.AiStudioComponent),
      },
      {
        path: 'subscriptions',
        title: 'STORVA · Subscriptions',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/subscriptions/subscriptions.component').then(
            (m) => m.SubscriptionsComponent,
          ),
      },
      {
        path: 'design',
        title: 'STORVA · Storefront Theme',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/theme-customizer/theme-customizer.component').then(
            (m) => m.ThemeCustomizerComponent,
          ),
      },
      {
        path: 'account',
        title: 'STORVA · Account',
        canActivate: [authGuard],
        loadComponent: () =>
          import('./features/account/account.component').then((m) => m.AccountComponent),
      },
      {
        path: 'settings',
        title: 'STORVA · Settings',
        canActivate: [roleGuard('store_owner', 'super_admin')],
        loadComponent: () =>
          import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  {
    path: '**',
    title: 'STORVA · Not Found',
    loadComponent: () =>
      import('./features/not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
];
