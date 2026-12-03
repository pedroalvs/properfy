import type {
  ExpireStaleOffersUseCase,
  ExpireStaleOffersOutput,
} from '../../application/use-cases/expire-stale-offers.use-case';

export class ExpireStaleOffersWorker {
  constructor(private readonly useCase: ExpireStaleOffersUseCase) {}

  async execute(): Promise<ExpireStaleOffersOutput> {
    return this.useCase.execute();
  }
}
