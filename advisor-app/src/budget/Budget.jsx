import { useClientBudget } from './useClientBudget.js';
import Skeleton from '../components/Skeleton.jsx';
import ErrorState from '../components/ErrorState.jsx';
import BudgetWizard from './BudgetWizard.jsx';
import { planView } from './planHistory.js';

export default function Budget({ clientUserId, advisorId, year, month, focusCategory, onDirtyChange, period, onPeriodChange, onEditLinkedExpense, actionsHost }) {
  const { data, loading, error, reload, save } = useClientBudget(clientUserId, advisorId);

  if (error) return <ErrorState onRetry={reload} />;
  if (loading || !data) {
    return (
      <div>
        <Skeleton height="48px" radius="12px" style={{ marginBottom: 20 }} />
        <Skeleton height="72px" radius="14px" />
      </div>
    );
  }

  return (
    <div>
      <BudgetWizard actionsHost={actionsHost} onEditLinkedExpense={onEditLinkedExpense} period={period} onPeriodChange={onPeriodChange} onDirtyChange={onDirtyChange} focusCategory={focusCategory} source={data} data={planView(data, year, month)} save={save} year={year} month={month} />
    </div>
  );
}
