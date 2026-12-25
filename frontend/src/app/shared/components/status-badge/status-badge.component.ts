import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type BadgeVariant = 'online' | 'degraded' | 'offline' | 'neutral';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-status-badge',
  standalone: true,
  templateUrl: './status-badge.component.html',
  styleUrl: './status-badge.component.css',
})
export class StatusBadgeComponent {
  readonly variant = input<BadgeVariant>('neutral');
  readonly label = input.required<string>();
}
