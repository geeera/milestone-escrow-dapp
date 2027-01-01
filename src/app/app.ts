import { ChangeDetectionStrategy, Component } from '@angular/core';
import { DealPage } from '../pages/deal';

@Component({
  selector: 'app-root',
  imports: [DealPage],
  template: '<app-deal-page />',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {}
