import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AppStateService } from '../../../core/services/app-state.service';
import { AuthService } from '../../../core/services/auth.service';

export interface NavItem {
  label: string;
  route: string;
  exact?: boolean;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
})
export class SidebarComponent {
  readonly appState = inject(AppStateService);
  readonly auth = inject(AuthService);

  readonly navItems: NavItem[] = [
    { label: 'Business type', route: '/start' },
    { label: 'Dashboard', route: '/dashboard' },
    { label: 'Stores', route: '/stores' },
    { label: 'Products', route: '/products' },
    { label: 'Orders', route: '/orders' },
    { label: 'Notifications', route: '/notifications' },
    { label: 'Customers', route: '/customers' },
    { label: 'Coupons', route: '/coupons' },
    { label: 'Analytics', route: '/analytics' },
    { label: 'Marketing', route: '/marketing' },
    { label: 'AI Studio', route: '/ai-studio' },
    { label: 'Reviews', route: '/reviews' },
    { label: 'Subscriptions', route: '/subscriptions' },
    { label: 'Theme Designer', route: '/design' },
    { label: 'Account', route: '/account' },
    { label: 'Settings', route: '/settings' },
  ];
}
