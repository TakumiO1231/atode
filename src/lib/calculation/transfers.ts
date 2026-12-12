export type Transfer = Readonly<{ from: string; to: string; yen: number }>;
export type TransferPlan = Readonly<{
  transfers: Transfer[];
  optimal: boolean;
}>;
type Account = Readonly<{ id: string; net: number }>;

const searchMs = 500;
const maxParticipants = 20;

// 先に実行可能な案を作る。支払う人から受け取る人へ直接送る。
function greedy(accounts: readonly Account[]): Transfer[] {
  const pending = accounts.map((a) => ({ ...a }));
  const result: Transfer[] = [];
  for (let i = 1; i < pending.length; i++) {
    let payer = pending[0],
      receiver = pending[0];
    for (const a of pending) {
      if (a.net < payer.net) payer = a;
      if (a.net > receiver.net) receiver = a;
    }
    const yen = Math.min(-payer.net, receiver.net);
    if (!yen) break;
    result.push({ from: payer.id, to: receiver.id, yen });
    payer.net += yen;
    receiver.net -= yen;
  }
  return result;
}

// 各人が受け取る額・支払う額を別々に検算する。中継、過払い、未払いを許さない。
function verified(
  accounts: readonly Account[],
  transfers: Transfer[],
  optimal: boolean,
): TransferPlan {
  const remaining = new Map(accounts.map((a) => [a.id, a.net]));
  for (const { from, to, yen } of transfers) {
    const debit = remaining.get(from) ?? 0;
    const credit = remaining.get(to) ?? 0;
    if (!Number.isSafeInteger(yen) || yen <= 0 || debit > -yen || credit < yen)
      throw new Error("送金額が残高と一致しません");
    remaining.set(from, debit + yen);
    remaining.set(to, credit - yen);
  }
  if ([...remaining.values()].some((v) => v !== 0))
    throw new Error("精算後の残高が0円になりません");
  return { transfers, optimal };
}

export function planTransfers(
  net: ReadonlyMap<string, number>,
  now: () => number = () => performance.now(),
): TransferPlan {
  const accounts: Account[] = [];
  let due = 0,
    receive = 0,
    payers = 0;
  for (const [id, value] of net) {
    if (!id.trim() || !Number.isSafeInteger(value))
      throw new Error("参加者と残高を確認してください");
    if (!value) continue;
    if (value < 0) {
      due -= value;
      payers++;
    } else receive += value;
    accounts.push({ id, net: value });
  }
  if (due !== receive || !Number.isSafeInteger(due))
    throw new Error("支払額と受取額の合計を確認してください");
  // DBの読込順や、どの参加者が見ているかで同点の結果を変えない。
  accounts.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const n = accounts.length;
  const lowerBound = Math.max(payers, n - payers);
  let best = greedy(accounts);
  if (best.length === lowerBound) return verified(accounts, best, true);
  // 退出者が加わって人数上限を超えた場合も、指数的にメモリを確保しない。
  if (n > maxParticipants) return verified(accounts, best, false);

  // 残高の和が0の組に分ける。k人の連結な組には最低k-1回の送金が必要で、
  // 組ごとに貪欲法で精算すれば高々k-1回。従って組数を最大化すればよい。
  // 末尾の1人を最後の組に固定する。残りの並べ方で、累積和が0になる
  // 位置の最大数を部分集合ごとに求める。0に戻るたびに1組を確定できる。
  const deadline = now() + searchMs;
  const size = 1 << (n - 1);
  const sum = new Float64Array(size);
  const count = new Uint8Array(size);
  const last = new Uint8Array(size);
  let found = 0;
  for (let mask = 1; mask < size; mask++) {
    if (((mask - 1) & 1023) === 0 && now() >= deadline)
      return verified(accounts, best, false);
    const low = mask & -mask;
    sum[mask] = sum[mask ^ low] + accounts[31 - Math.clz32(low)].net;
    let max = -1;
    for (let rest = mask; rest; rest &= rest - 1) {
      const bit = rest & -rest;
      const prior = count[mask ^ bit];
      if (prior > max) {
        max = prior;
        last[mask] = 31 - Math.clz32(bit);
      }
    }
    count[mask] = max + Number(sum[mask] === 0);
    if (count[mask] <= found) continue;
    // 初めて組数が増えた時点では、この集合自体の和も0。
    // 探索の途中でも全員を精算できる案だけを保持する。
    found = count[mask];
    let group: Account[] = [];
    const candidate: Transfer[] = [];
    for (let rest = mask; rest;) {
      const i = last[rest];
      group.push(accounts[i]);
      rest ^= 1 << i;
      if (sum[rest] === 0) {
        candidate.push(...greedy(group));
        group = [];
      }
    }
    candidate.push(...greedy(accounts.filter((_, i) => !(mask & (1 << i)))));
    if (candidate.length < best.length) best = candidate;
    if (best.length === lowerBound) return verified(accounts, best, true);
  }
  return verified(accounts, best, true);
}
