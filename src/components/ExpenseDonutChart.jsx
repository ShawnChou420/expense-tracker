import { bind, component, onBeforeUnmount, onMounted } from '../lib/component.js'
import { nextTick, ref, watch } from '../lib/state.js'
import { ArcElement, Chart, DoughnutController, Legend, Tooltip } from 'chart.js'
import { displayAud } from '../services/amountPrivacy.js'
import './ExpenseDonutChart.scoped.css'

export const ExpenseDonutChart = component(
  (props, { emit }) => {
    Chart.register(ArcElement, DoughnutController, Legend, Tooltip)

    const canvas = ref(null)
    let chart = null

    function renderChart() {
      if (!canvas.value || !props.distribution.chart.length) return
      chart?.destroy()
      chart = new Chart(canvas.value, {
        type: 'doughnut',
        data: {
          labels: props.distribution.chart.map((entry) => entry.label),
          datasets: [
            {
              data: props.distribution.chart.map((entry) => entry.amountCents),
              backgroundColor: props.distribution.chart.map((entry) => entry.color),
              borderColor: '#fff',
              borderWidth: 3,
              hoverOffset: 4,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          cutout: '72%',
          onClick: (_event, elements) => {
            if (elements[0]) emit('select', props.distribution.chart[elements[0].index])
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: { label: (context) => `${context.label} ${props.format(context.parsed)}` },
            },
          },
        },
      })
    }

    onMounted(renderChart)
    onBeforeUnmount(() => chart?.destroy())
    watch(
      () => props.distribution,
      () => nextTick(renderChart),
    )
    watch(
      () => props.active,
      (active) => {
        if (active) nextTick(() => chart?.resize())
      },
    )

    return () => (
      <div className="donut-frame">
        <canvas ref={bind(canvas)} aria-label="已支付支出環形圖，點擊區塊查看金額" role="img" />
        <div className="donut-center">
          <small>{props.centerLabel}</small>
          <strong>{props.format(props.distribution.totalCents)}</strong>
        </div>
      </div>
    )
  },
  {
    name: 'ExpenseDonutChart',
    props: { distribution: undefined, active: false, format: displayAud, centerLabel: '已支付' },
  },
)
