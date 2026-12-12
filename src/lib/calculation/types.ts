export type Entry = Readonly<{ memberId: string; yen: number }>;
export type Expense = Readonly<{
  payments: readonly Entry[];
  allocations: readonly Entry[];
}>;
export type Unit = 1 | 100 | 500 | 1000;
