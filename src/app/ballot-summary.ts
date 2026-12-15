import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { BallotScore } from './ballot';

@Component({
  selector: 'app-ballot-summary',
  imports: [CurrencyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="row mb-2">
      <div class="col-6">
        <dt class="text-body-secondary fw-normal">Donation owed</dt>
        <dd class="fs-2 text-primary-emphasis fw-semibold">
          {{ score().donate | currency: 'USD' : 'symbol' : '1.0-0' }}
        </dd>
      </div>
      <div class="col-6">
        <dt class="text-body-secondary fw-normal">Raffle tickets</dt>
        <dd class="fs-2 text-primary-emphasis fw-semibold">{{ score().tickets }}</dd>
      </div>
    </dl>
    @if (score().pending) {
      <p class="text-body-secondary">
        {{ score().pending | currency: 'USD' : 'symbol' : '1.0-0' }} still waiting on results.
      </p>
    }
    @if (details()) {
      <ul class="list-group list-group-flush">
        @for (line of score().lines; track line.cat) {
          <li class="list-group-item px-0 bg-transparent">
            <span
              class="material-symbols-outlined"
              aria-hidden="true"
              [class.text-success]="line.status === 'won'"
              [class.text-danger]="line.status === 'lost'"
              >{{
                line.status === 'won'
                  ? 'check_circle'
                  : line.status === 'lost'
                    ? 'cancel'
                    : 'schedule'
              }}</span
            >
            <span class="visually-hidden">{{ line.status }}:</span>
            <strong>{{ line.cat }}</strong>: {{ line.pick }} ({{
              line.bet | currency: 'USD' : 'symbol' : '1.0-0'
            }})
            @if (line.status === 'lost') {
              <span class="text-body-secondary">Winner: {{ line.winner }}</span>
            }
          </li>
        }
      </ul>
    }
  `,
})
export class BallotSummary {
  readonly score = input.required<BallotScore>();
  readonly details = input(false);
}
