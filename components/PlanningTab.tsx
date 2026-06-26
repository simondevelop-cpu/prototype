'use client';

import { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

dayjs.extend(utc);

type PlanningStep = 'start' | 'target' | 'categories' | 'saved';
type PlanTone = 'happy' | 'change';

interface PlanningTabProps {
  userId?: string | number;
  summary: any[];
  transactions: any[];
  loading: boolean;
}

interface CategoryTarget {
  category: string;
  historicalAverage: number;
  target: number;
}

interface ShortTermGoal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  monthlyContribution: number;
}

interface SavedPlan {
  savedAt: string;
  monthlyIncome: number;
  historicalMonthlyIncome: number;
  historicalMonthlySpending: number;
  targetMonthlySpending: number;
  targetMonthlySaving: number;
  categoryTargets: CategoryTarget[];
  goals: ShortTermGoal[];
  planTone: PlanTone;
}

const formatCurrency = (amount: number) =>
  `$${Math.round(Math.abs(amount || 0)).toLocaleString()}`;

const formatSignedCurrency = (amount: number) => {
  const rounded = Math.round(amount || 0);
  if (rounded === 0) return '$0';
  return `${rounded > 0 ? '+' : '-'}$${Math.abs(rounded).toLocaleString()}`;
};

const parseMoneyInput = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
};

export default function PlanningTab({ userId, summary, transactions, loading }: PlanningTabProps) {
  const storageKey = `ci.planning.plan.${userId || 'anonymous'}`;
  const [step, setStep] = useState<PlanningStep>('start');
  const [planTone, setPlanTone] = useState<PlanTone>('happy');
  const [adjustedIncome, setAdjustedIncome] = useState<number | null>(null);
  const [adjustedSpending, setAdjustedSpending] = useState<number | null>(null);
  const [categoryTargets, setCategoryTargets] = useState<Record<string, number>>({});
  const [savedPlan, setSavedPlan] = useState<SavedPlan | null>(null);
  const [activePlanTab, setActivePlanTab] = useState('overall');
  const [goalDraft, setGoalDraft] = useState({
    name: '',
    targetAmount: '',
    currentAmount: '',
    monthlyContribution: '',
  });

  const monthKeys = useMemo(
    () => summary.map((month) => dayjs.utc(month.month).format('YYYY-MM')),
    [summary]
  );

  const monthCount = Math.max(summary.length, 1);

  const historicalMonthlyIncome = useMemo(
    () => summary.reduce((sum, month) => sum + (Number(month.income) || 0), 0) / monthCount,
    [summary, monthCount]
  );

  const historicalMonthlySpending = useMemo(
    () => summary.reduce((sum, month) => sum + Math.abs(Number(month.expense) || 0), 0) / monthCount,
    [summary, monthCount]
  );

  const historicalCategories = useMemo(() => {
    const summaryMonthSet = new Set(monthKeys);
    const categoryTotals = new Map<string, number>();

    transactions.forEach((tx) => {
      if (tx.cashflow !== 'expense') return;

      const txMonth = tx.date ? dayjs.utc(tx.date).format('YYYY-MM') : null;
      if (summaryMonthSet.size > 0 && txMonth && !summaryMonthSet.has(txMonth)) return;

      const category = tx.category || 'Uncategorised';
      categoryTotals.set(category, (categoryTotals.get(category) || 0) + Math.abs(Number(tx.amount) || 0));
    });

    const categories = Array.from(categoryTotals.entries())
      .map(([category, total]) => ({
        category,
        historicalAverage: total / monthCount,
      }))
      .filter((category) => category.historicalAverage > 0)
      .sort((a, b) => b.historicalAverage - a.historicalAverage);

    if (!categories.length && historicalMonthlySpending > 0) {
      return [{ category: 'Uncategorised spending', historicalAverage: historicalMonthlySpending }];
    }

    return categories;
  }, [historicalMonthlySpending, monthCount, monthKeys, transactions]);

  useEffect(() => {
    const storedPlan = localStorage.getItem(storageKey);
    if (!storedPlan) return;

    try {
      const parsedPlan = JSON.parse(storedPlan) as SavedPlan;
      setSavedPlan(parsedPlan);
      setStep('saved');
      setActivePlanTab('overall');
    } catch (error) {
      console.error('Failed to load saved planning data:', error);
      localStorage.removeItem(storageKey);
    }
  }, [storageKey]);

  useEffect(() => {
    setCategoryTargets((currentTargets) => {
      if (Object.keys(currentTargets).length > 0) return currentTargets;

      return historicalCategories.reduce<Record<string, number>>((targets, category) => {
        targets[category.category] = category.historicalAverage;
        return targets;
      }, {});
    });
  }, [historicalCategories]);

  const monthlyIncome = adjustedIncome ?? historicalMonthlyIncome;
  const monthlySpending = adjustedSpending ?? historicalMonthlySpending;
  const monthlySaving = monthlyIncome - monthlySpending;

  const categoryRows = historicalCategories.map((category) => ({
    category: category.category,
    historicalAverage: category.historicalAverage,
    target: categoryTargets[category.category] ?? category.historicalAverage,
    impact: category.historicalAverage - (categoryTargets[category.category] ?? category.historicalAverage),
  }));

  const totalTargetSpending = categoryRows.length
    ? categoryRows.reduce((sum, category) => sum + category.target, 0)
    : monthlySpending;
  const targetMonthlySaving = monthlyIncome - totalTargetSpending;
  const totalSavingImpact = historicalMonthlySpending - totalTargetSpending;

  const handleCategoryTargetChange = (category: string, value: string) => {
    setCategoryTargets((currentTargets) => ({
      ...currentTargets,
      [category]: parseMoneyInput(value),
    }));
  };

  const savePlan = () => {
    const nextPlan: SavedPlan = {
      savedAt: new Date().toISOString(),
      monthlyIncome,
      historicalMonthlyIncome,
      historicalMonthlySpending,
      targetMonthlySpending: totalTargetSpending,
      targetMonthlySaving,
      categoryTargets: categoryRows.map(({ category, historicalAverage, target }) => ({
        category,
        historicalAverage,
        target,
      })),
      goals: savedPlan?.goals || [],
      planTone,
    };

    localStorage.setItem(storageKey, JSON.stringify(nextPlan));
    setSavedPlan(nextPlan);
    setActivePlanTab('overall');
    setStep('saved');
  };

  const resetPlan = () => {
    localStorage.removeItem(storageKey);
    setSavedPlan(null);
    setStep('start');
    setActivePlanTab('overall');
  };

  const updatePlanGoals = (goals: ShortTermGoal[]) => {
    if (!savedPlan) return;

    const nextPlan = { ...savedPlan, goals };
    localStorage.setItem(storageKey, JSON.stringify(nextPlan));
    setSavedPlan(nextPlan);
  };

  const addGoal = () => {
    if (!goalDraft.name.trim()) return;

    const nextGoal: ShortTermGoal = {
      id: `${Date.now()}`,
      name: goalDraft.name.trim(),
      targetAmount: parseMoneyInput(goalDraft.targetAmount),
      currentAmount: parseMoneyInput(goalDraft.currentAmount),
      monthlyContribution: parseMoneyInput(goalDraft.monthlyContribution),
    };

    updatePlanGoals([...(savedPlan?.goals || []), nextGoal]);
    setActivePlanTab(nextGoal.id);
    setGoalDraft({ name: '', targetAmount: '', currentAmount: '', monthlyContribution: '' });
  };

  if (loading) {
    return (
      <div className="min-h-[55vh] flex items-center justify-center">
        <div className="text-gray-500">Loading planning data...</div>
      </div>
    );
  }

  if (step === 'start') {
    return (
      <div className="min-h-[55vh] flex items-center justify-center">
        <button
          onClick={() => setStep('target')}
          className="px-8 py-4 bg-blue-600 text-white rounded-lg font-semibold text-lg hover:bg-blue-700 transition-colors shadow-md"
        >
          Start your financial plan
        </button>
      </div>
    );
  }

  if (step === 'target') {
    return (
      <div className="max-w-3xl mx-auto">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h2 className="text-3xl font-bold text-gray-900 mb-4">Spending and saving target</h2>
          <p className="text-gray-700 leading-relaxed mb-8">
            Using the information you uploaded, we calculated your average monthly income and spending.
            If we don't have the full picture, you can adjust the income and spending. Your monthly
            saving is calculated as the difference between your income and spending.
          </p>

          <div className="divide-y divide-gray-200 border border-gray-200 rounded-xl overflow-hidden">
            <PlanningMetricRow
              label="Average monthly income"
              helpText="Calculated based on historical information"
              value={monthlyIncome}
              isAdjusted={adjustedIncome !== null}
              onAdjust={() => setAdjustedIncome(historicalMonthlyIncome)}
              onRevert={() => setAdjustedIncome(null)}
              onChange={(value) => setAdjustedIncome(parseMoneyInput(value))}
            />
            <PlanningMetricRow
              label="Average monthly spending"
              helpText="Calculated based on historical information"
              value={monthlySpending}
              isAdjusted={adjustedSpending !== null}
              onAdjust={() => setAdjustedSpending(historicalMonthlySpending)}
              onRevert={() => setAdjustedSpending(null)}
              onChange={(value) => setAdjustedSpending(parseMoneyInput(value))}
            />
            <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-4 p-5 items-center bg-gray-50">
              <div>
                <p className="font-semibold text-gray-900">Monthly saving / (drawdown)</p>
                <p className="text-sm text-gray-600">Income less spending</p>
              </div>
              <p className={`text-2xl font-bold text-right ${monthlySaving >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                {monthlySaving >= 0 ? formatCurrency(monthlySaving) : `(${formatCurrency(monthlySaving)})`}
              </p>
            </div>
          </div>

          <div className="mt-8 text-center">
            <p className="text-lg font-semibold text-gray-900 mb-4">Are you happy with your monthly saving?</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <button
                onClick={() => {
                  setPlanTone('happy');
                  setStep('categories');
                }}
                className="px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
              >
                Yes!
              </button>
              <button
                onClick={() => {
                  setPlanTone('change');
                  setStep('categories');
                }}
                className="px-6 py-3 bg-white text-blue-700 border border-blue-200 rounded-lg font-medium hover:bg-blue-50 transition-colors"
              >
                I'm looking to make a change
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'categories') {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <h2 className="text-3xl font-bold text-gray-900 mb-4">Spending by category</h2>
          {planTone === 'happy' ? (
            <p className="text-gray-700 leading-relaxed mb-6">
              We're happy to hear you're on track! If you are curious, your detailed spending by category
              is below. You can adjust any of the categories you'd like, but if you're comfortable with
              your current habits, you can click the save button below.
            </p>
          ) : (
            <div className="text-gray-700 leading-relaxed mb-6">
              <p className="mb-4">
                Let's get you on track. Your historical spending by category is below in the left column.
                In the next column, you can input your new target spending by category, and see the impact
                it has on your monthly saving.
              </p>
              <p className="font-semibold text-gray-900 mb-2">A few tips to help you:</p>
              <ol className="list-decimal pl-5 space-y-2">
                <li>
                  This will be more efficient if you have a monthly saving goal in mind. Try to come up
                  with a realistic target: set an achievable goal, and if all goes well, you can set a
                  more ambitious goal later.
                </li>
                <li>
                  Focus on the expenses you can control. It might not be possible to change your rent or
                  bills, but there are categories that you can change.
                </li>
                <li>To make a big change, focus on big categories.</li>
              </ol>
            </div>
          )}

          {adjustedSpending !== null && (
            <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Your category targets start from historical averages. Adjust the rows below if you want
              category targets to match the spending amount you entered on the previous screen.
            </div>
          )}

          <div className="overflow-x-auto border border-gray-200 rounded-xl">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-medium text-gray-500 uppercase">Category</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-gray-500 uppercase">Historical average</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-gray-500 uppercase">Target</th>
                  <th className="px-5 py-3 text-right text-xs font-medium text-gray-500 uppercase">Impact on monthly saving</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {categoryRows.map((category) => (
                  <tr key={category.category} className="hover:bg-gray-50">
                    <td className="px-5 py-4 text-sm font-medium text-gray-900">{category.category}</td>
                    <td className="px-5 py-4 text-sm text-right text-gray-900">
                      {formatCurrency(category.historicalAverage)}
                    </td>
                    <td className="px-5 py-4 text-right">
                      <input
                        type="number"
                        min="0"
                        value={Math.round(category.target)}
                        onChange={(event) => handleCategoryTargetChange(category.category, event.target.value)}
                        className="w-32 px-3 py-2 border border-gray-300 rounded-lg text-right focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                      />
                    </td>
                    <td className={`px-5 py-4 text-sm text-right font-semibold ${category.impact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {formatSignedCurrency(category.impact)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 border-t border-gray-200">
                <tr>
                  <td className="px-5 py-4 text-sm font-bold text-gray-900">Total spending</td>
                  <td className="px-5 py-4 text-sm text-right font-bold text-gray-900">
                    {formatCurrency(historicalMonthlySpending)}
                  </td>
                  <td className="px-5 py-4 text-sm text-right font-bold text-gray-900">
                    {formatCurrency(totalTargetSpending)}
                  </td>
                  <td className={`px-5 py-4 text-sm text-right font-bold ${totalSavingImpact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {formatSignedCurrency(totalSavingImpact)}
                  </td>
                </tr>
                <tr>
                  <td className="px-5 py-4 text-sm font-bold text-gray-900">Monthly saving</td>
                  <td className="px-5 py-4 text-sm text-right font-bold text-gray-900">
                    {formatSignedCurrency(monthlyIncome - historicalMonthlySpending)}
                  </td>
                  <td className="px-5 py-4 text-sm text-right font-bold text-gray-900">
                    {formatSignedCurrency(targetMonthlySaving)}
                  </td>
                  <td className="px-5 py-4 text-sm text-right font-bold text-gray-900">
                    {formatSignedCurrency(totalSavingImpact)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="mt-6 flex flex-col sm:flex-row justify-between gap-3">
            <button
              onClick={() => setStep('target')}
              className="px-5 py-3 bg-white text-gray-700 border border-gray-300 rounded-lg font-medium hover:bg-gray-50 transition-colors"
            >
              Back
            </button>
            <button
              onClick={savePlan}
              className="px-5 py-3 bg-orange-500 text-white rounded-lg font-semibold hover:bg-orange-600 transition-colors shadow-sm"
            >
              Save budget with {formatCurrency(targetMonthlySaving)} saving target
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!savedPlan) return null;

  const activeGoal = savedPlan.goals.find((goal) => goal.id === activePlanTab);

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-blue-600 mb-1">Saved financial plan</p>
            <h2 className="text-3xl font-bold text-gray-900">Your budget plan</h2>
            <p className="text-gray-600 mt-2">
              Budget started {dayjs(savedPlan.savedAt).format('MMM D, YYYY')} with a monthly saving target of{' '}
              <span className="font-semibold text-gray-900">{formatCurrency(savedPlan.targetMonthlySaving)}</span>.
            </p>
          </div>
          <button
            onClick={resetPlan}
            className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            Start over
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            onClick={() => setActivePlanTab('overall')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              activePlanTab === 'overall'
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
            }`}
          >
            Overall spend
          </button>
          {savedPlan.goals.map((goal) => (
            <button
              key={goal.id}
              onClick={() => setActivePlanTab(goal.id)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                activePlanTab === goal.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              {goal.name}
            </button>
          ))}
        </div>
      </div>

      {activePlanTab === 'overall' ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
            <BudgetCashflowChart summary={summary} plan={savedPlan} />
            <CategoryDeltaPanel categories={savedPlan.categoryTargets} />
          </div>
          <ShortTermGoalEditor
            goalDraft={goalDraft}
            onGoalDraftChange={setGoalDraft}
            onAddGoal={addGoal}
            monthlySavingTarget={savedPlan.targetMonthlySaving}
          />
        </>
      ) : activeGoal ? (
        <GoalChart goal={activeGoal} />
      ) : null}
    </div>
  );
}

function PlanningMetricRow({
  label,
  helpText,
  value,
  isAdjusted,
  onAdjust,
  onRevert,
  onChange,
}: {
  label: string;
  helpText: string;
  value: number;
  isAdjusted: boolean;
  onAdjust: () => void;
  onRevert: () => void;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_auto] gap-4 p-5 items-center bg-white">
      <div>
        <p className="font-semibold text-gray-900">{label}</p>
        <p className="text-sm text-gray-600">{helpText}</p>
      </div>
      <div className="text-right">
        {isAdjusted ? (
          <input
            type="number"
            min="0"
            value={Math.round(value)}
            onChange={(event) => onChange(event.target.value)}
            className="w-36 px-3 py-2 border border-gray-300 rounded-lg text-right text-lg font-semibold focus:ring-2 focus:ring-blue-500 focus:border-transparent"
          />
        ) : (
          <p className="text-2xl font-bold text-gray-900">{formatCurrency(value)}</p>
        )}
      </div>
      <button
        onClick={isAdjusted ? onRevert : onAdjust}
        className="px-3 py-2 text-sm font-medium text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded-lg transition-colors"
      >
        {isAdjusted ? 'Revert to historical' : 'Adjust'}
      </button>
    </div>
  );
}

function BudgetCashflowChart({ summary, plan }: { summary: any[]; plan: SavedPlan }) {
  const lastHistoricalMonth = summary.length ? dayjs.utc(summary[summary.length - 1].month) : dayjs.utc();
  const firstBudgetMonth = lastHistoricalMonth.add(1, 'month');
  const topCategoryDeltas = plan.categoryTargets
    .map((category) => ({
      category: category.category,
      delta: category.historicalAverage - category.target,
    }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
    .slice(0, 4);

  const chartData = [
    ...summary.map((month) => ({
      month: dayjs.utc(month.month).format('MMM YY'),
      actualExpense: Math.abs(Number(month.expense) || 0),
      budgetExpense: null,
      isBudgetMonth: false,
    })),
    ...Array.from({ length: 3 }).map((_, index) => {
      const month = firstBudgetMonth.add(index, 'month');
      return {
        month: month.format('MMM YY'),
        actualExpense: null,
        budgetExpense: plan.targetMonthlySpending,
        isBudgetMonth: index === 0,
      };
    }),
  ];

  const startMonthLabel = firstBudgetMonth.format('MMM YY');

  const CustomTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload?.length) return null;

    return (
      <div className="bg-white p-4 rounded-lg shadow-xl border border-gray-200 max-w-xs">
        <p className="font-semibold text-gray-900 mb-2">{label}</p>
        {payload.map((entry: any) => (
          <div key={entry.dataKey} className="flex items-center justify-between gap-4 text-sm">
            <span className="font-medium" style={{ color: entry.color }}>
              {entry.name}
            </span>
            <span className="font-bold">{formatCurrency(entry.value || 0)}</span>
          </div>
        ))}
        <div className="border-t border-gray-200 mt-3 pt-3">
          <p className="text-xs font-semibold text-gray-700 mb-1">Category deltas</p>
          {topCategoryDeltas.map((category) => (
            <div key={category.category} className="flex items-center justify-between gap-3 text-xs text-gray-600">
              <span>{category.category}</span>
              <span className={category.delta >= 0 ? 'text-green-600' : 'text-red-600'}>
                {formatSignedCurrency(category.delta)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div>
          <h3 className="text-xl font-bold text-gray-900">Cashflow by month</h3>
          <p className="text-sm text-gray-600">Actual expenses with your new budget target marked from the start month.</p>
        </div>
        <span className="text-xs font-medium text-orange-700 bg-orange-50 border border-orange-200 rounded-full px-3 py-1">
          Budget starts {startMonthLabel}
        </span>
      </div>
      <div className="h-96">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
            <XAxis dataKey="month" stroke="#6B7280" style={{ fontSize: '13px' }} />
            <YAxis stroke="#6B7280" tickFormatter={(value) => `$${Number(value).toLocaleString()}`} />
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ paddingTop: '20px' }} iconType="circle" />
            <ReferenceLine x={startMonthLabel} stroke="#F97316" strokeDasharray="4 4" label="Budget starts" />
            <Bar dataKey="actualExpense" fill="#EF4444" radius={[8, 8, 0, 0]} name="Actual expenses" />
            <Line
              type="monotone"
              dataKey="budgetExpense"
              stroke="#F97316"
              strokeWidth={3}
              dot={{ r: 5 }}
              name="Budget target"
              connectNulls
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function CategoryDeltaPanel({ categories }: { categories: CategoryTarget[] }) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
      <h3 className="text-xl font-bold text-gray-900 mb-2">Category impact</h3>
      <p className="text-sm text-gray-600 mb-5">See the monthly saving delta behind the overall spend target.</p>
      <div className="space-y-3">
        {categories.map((category) => {
          const impact = category.historicalAverage - category.target;
          return (
            <div key={category.category} className="border border-gray-200 rounded-lg p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-gray-900">{category.category}</p>
                  <p className="text-xs text-gray-500">
                    {formatCurrency(category.historicalAverage)} historical to {formatCurrency(category.target)} target
                  </p>
                </div>
                <span className={`font-bold ${impact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                  {formatSignedCurrency(impact)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ShortTermGoalEditor({
  goalDraft,
  onGoalDraftChange,
  onAddGoal,
  monthlySavingTarget,
}: {
  goalDraft: { name: string; targetAmount: string; currentAmount: string; monthlyContribution: string };
  onGoalDraftChange: (draft: { name: string; targetAmount: string; currentAmount: string; monthlyContribution: string }) => void;
  onAddGoal: () => void;
  monthlySavingTarget: number;
}) {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-5">
        <div>
          <h3 className="text-xl font-bold text-gray-900">Short-term goals</h3>
          <p className="text-sm text-gray-600 mt-1">
            Add goals to create a separate tracking chart for each one. Your current monthly saving target is{' '}
            <span className="font-semibold text-gray-900">{formatCurrency(monthlySavingTarget)}</span>.
          </p>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <input
          value={goalDraft.name}
          onChange={(event) => onGoalDraftChange({ ...goalDraft, name: event.target.value })}
          placeholder="Goal name"
          className="md:col-span-2 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <input
          type="number"
          min="0"
          value={goalDraft.targetAmount}
          onChange={(event) => onGoalDraftChange({ ...goalDraft, targetAmount: event.target.value })}
          placeholder="Target $"
          className="px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <input
          type="number"
          min="0"
          value={goalDraft.currentAmount}
          onChange={(event) => onGoalDraftChange({ ...goalDraft, currentAmount: event.target.value })}
          placeholder="Saved now $"
          className="px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
        <input
          type="number"
          min="0"
          value={goalDraft.monthlyContribution}
          onChange={(event) => onGoalDraftChange({ ...goalDraft, monthlyContribution: event.target.value })}
          placeholder="Monthly $"
          className="px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        />
      </div>
      <div className="mt-4">
        <button
          onClick={onAddGoal}
          className="px-5 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
        >
          Add goal chart
        </button>
      </div>
    </div>
  );
}

function GoalChart({ goal }: { goal: ShortTermGoal }) {
  const chartData = Array.from({ length: 12 }).map((_, index) => {
    const projectedAmount = Math.min(goal.targetAmount, goal.currentAmount + goal.monthlyContribution * index);
    return {
      month: dayjs().add(index, 'month').format('MMM YY'),
      projectedAmount,
      targetAmount: goal.targetAmount,
    };
  });

  const monthsToTarget =
    goal.monthlyContribution > 0
      ? Math.max(0, Math.ceil((goal.targetAmount - goal.currentAmount) / goal.monthlyContribution))
      : null;

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4 mb-6">
        <div>
          <h3 className="text-2xl font-bold text-gray-900">{goal.name}</h3>
          <p className="text-sm text-gray-600 mt-1">
            {formatCurrency(goal.currentAmount)} saved toward {formatCurrency(goal.targetAmount)} with{' '}
            {formatCurrency(goal.monthlyContribution)} planned each month.
          </p>
        </div>
        {monthsToTarget !== null && (
          <span className="text-sm font-medium text-green-700 bg-green-50 border border-green-200 rounded-full px-3 py-1">
            {monthsToTarget === 0 ? 'Target reached' : `${monthsToTarget} months to target`}
          </span>
        )}
      </div>
      <div className="h-96">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
            <XAxis dataKey="month" stroke="#6B7280" style={{ fontSize: '13px' }} />
            <YAxis stroke="#6B7280" tickFormatter={(value) => `$${Number(value).toLocaleString()}`} />
            <Tooltip formatter={(value: number) => formatCurrency(value)} />
            <Legend wrapperStyle={{ paddingTop: '20px' }} iconType="circle" />
            <Line type="monotone" dataKey="projectedAmount" stroke="#2563EB" strokeWidth={3} name="Projected savings" />
            <Line type="monotone" dataKey="targetAmount" stroke="#22C55E" strokeDasharray="5 5" name="Goal target" />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
