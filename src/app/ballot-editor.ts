import { ChangeDetectionStrategy, Component, input, OnInit, output } from '@angular/core';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { BallotDraft, DraftPick } from './ballot';
import { Category, NOMINEES } from './ballot-data';

function pickAndBet(control: AbstractControl): ValidationErrors | null {
  const pick: unknown = control.get('pick')?.value;
  const bet: unknown = control.get('bet')?.value;
  const note: unknown = control.get('note')?.value;
  if (!pick) return (bet !== null && bet !== '') || note ? { incomplete: true } : null;
  return typeof bet === 'number' && Number.isSafeInteger(bet) && bet > 0 && bet <= 100000
    ? null
    : { incomplete: true };
}
function atLeastOnePick(control: AbstractControl): ValidationErrors | null {
  return control instanceof FormArray && control.controls.some((row) => !!row.get('pick')?.value)
    ? null
    : { noPicks: true };
}
function createPick(p: DraftPick) {
  return new FormGroup(
    {
      cat: new FormControl<Category>(p.cat, { nonNullable: true }),
      pick: new FormControl(p.pick, { nonNullable: true }),
      bet: new FormControl<number | null>(p.bet),
      note: new FormControl(p.note, { nonNullable: true }),
    },
    { validators: pickAndBet },
  );
}

@Component({
  selector: 'app-ballot-editor',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate class="card shadow-sm">
      <div class="card-body">
        <h2 class="h4">Picks and bets</h2>
        <p class="text-body-secondary">
          Choose a nominee and a whole-dollar bet from $1 to $100,000. Leave both blank to skip a
          category.
        </p>
        @if (draft().ballotNumber) {
          <p class="small">Ballot number read from photo: {{ draft().ballotNumber }}</p>
        }
        @if (draft().warnings?.length) {
          <div class="alert alert-warning" role="alert">
            <ul class="mb-0">
              @for (warning of draft().warnings; track $index) {
                <li>{{ warning }}</li>
              }
            </ul>
          </div>
        }
        <fieldset [disabled]="busy()">
          <div class="row g-3 mb-4">
            <div class="col-md-6">
              <label for="guest-name" class="form-label">Your name</label
              ><input
                id="guest-name"
                autocomplete="name"
                class="form-control"
                formControlName="name"
                [class.is-invalid]="submitted && form.controls.name.invalid"
              />
              <div class="invalid-feedback">Enter your name.</div>
            </div>
            <div class="col-md-6">
              <label for="guest-email" class="form-label">Email</label
              ><input
                id="guest-email"
                type="email"
                autocomplete="email"
                class="form-control"
                formControlName="email"
                [class.is-invalid]="submitted && form.controls.email.invalid"
              />
              <div class="invalid-feedback">Enter a valid email address.</div>
            </div>
          </div>
          <div formArrayName="picks">
            @for (row of form.controls.picks.controls; track row; let i = $index) {
              <div [formGroupName]="i" class="row g-2 align-items-start border-top py-3">
                <div class="col-12 col-md-4">
                  <label [for]="'pick-' + i" class="form-label fw-medium">{{
                    row.controls.cat.value
                  }}</label>
                </div>
                <div class="col-8 col-md-6">
                  <select
                    [id]="'pick-' + i"
                    class="form-select"
                    formControlName="pick"
                    [class.is-invalid]="submitted && row.invalid"
                    (change)="pickChanged(i)"
                  >
                    <option value="">-- skip --</option>
                    @for (nominee of nominees[row.controls.cat.value]; track nominee) {
                      <option [value]="nominee">{{ nominee }}</option>
                    }
                  </select>
                </div>
                <div class="col-4 col-md-2">
                  <label class="visually-hidden" [for]="'bet-' + i"
                    >{{ row.controls.cat.value }} bet in dollars</label
                  ><input
                    [id]="'bet-' + i"
                    type="number"
                    min="1"
                    max="100000"
                    step="1"
                    inputmode="numeric"
                    placeholder="$"
                    class="form-control"
                    formControlName="bet"
                    [class.is-invalid]="submitted && row.invalid"
                  />
                </div>
                @if (row.controls.note.value) {
                  <p
                    class="small mb-0"
                    [class.text-danger]="!row.controls.pick.value"
                    [class.text-warning-emphasis]="row.controls.pick.value"
                  >
                    {{ row.controls.note.value }}
                  </p>
                }
                @if (submitted && row.invalid) {
                  <p class="text-danger small mb-0">
                    Choose a nominee and a whole-dollar bet from $1 to $100,000, or leave both
                    blank.
                  </p>
                }
              </div>
            }
          </div>
          @if (submitted && form.controls.picks.hasError('noPicks')) {
            <p role="alert" class="text-danger">Enter at least one pick.</p>
          }
          @if (submitted && form.invalid) {
            <p role="alert" class="text-danger">Please fix the highlighted fields.</p>
          }
          <div class="d-flex flex-wrap gap-2 mt-3">
            <button type="submit" class="btn btn-primary" [disabled]="locked()">
              Submit ballot
            </button>
            <button
              type="button"
              class="btn btn-outline-secondary"
              [disabled]="locked()"
              (click)="clearPicks()"
            >
              Clear picks and bets
            </button>
            <button type="button" class="btn btn-outline-primary" (click)="cancelled.emit()">
              Cancel
            </button>
          </div>
        </fieldset>
      </div>
    </form>
  `,
})
export class BallotEditor implements OnInit {
  readonly draft = input.required<BallotDraft>();
  readonly busy = input(false);
  readonly locked = input(false);
  readonly saved = output<BallotDraft>();
  readonly cancelled = output<void>();
  readonly nominees = NOMINEES;
  submitted = false;
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/^\S+@\S+\.\S+$/)],
    }),
    picks: new FormArray<ReturnType<typeof createPick>>([], { validators: atLeastOnePick }),
  });
  ngOnInit(): void {
    const draft = this.draft();
    this.form.patchValue({ name: draft.name, email: draft.email });
    for (const pick of draft.picks) this.form.controls.picks.push(createPick(pick));
  }
  pickChanged(index: number): void {
    if (this.busy() || this.locked()) return;
    const row = this.form.controls.picks.at(index);
    row.controls.note.setValue('');
    if (!row.controls.pick.value) row.controls.bet.setValue(null);
  }
  clearPicks(): void {
    if (this.busy() || this.locked()) return;
    for (const row of this.form.controls.picks.controls) {
      row.patchValue({ pick: '', bet: null, note: '' });
      row.markAsUntouched();
    }
    this.form.markAsDirty();
    this.submitted = false;
  }
  submit(): void {
    if (this.busy() || this.locked()) return;
    this.submitted = true;
    this.form.markAllAsTouched();
    if (this.form.valid) this.saved.emit(this.form.getRawValue());
  }
}
