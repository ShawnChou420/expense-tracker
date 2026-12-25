import { bind, component, onBeforeUnmount, onMounted } from '../lib/component.js'
import { nextTick, ref, watch } from '../lib/state.js'
import {
  Chart,
  CategoryScale,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js'
import { displayAud } from '../services/amountPrivacy.js'
import './IncomeTrendChart.scoped.css'

export const IncomeTrendChart = component(
  (props, { emit }) => {
    Chart.register(
      CategoryScale,
      Filler,
      Legend,
      LineController,
      LineElement,
      LinearScale,
      PointElement,
      Tooltip,
    )

    const canvas = ref(null)
    let chart = null

    function renderChart() {
      if (!canvas.value || !props.points.length) return
      chart?.destroy()
      const key = props.mode === 'actual' ? 'actualCents' : 'estimatedCents'
      chart = new Chart(canvas.value, {
        type: 'line',
        data: {
          labels: props.points.map((point) => point.date.slice(5)),
          datasets: [
            {
              label: props.mode === 'actual' ? '已收車資' : '預估工作收入',
              data: props.points.map((point) => point[key] / 100),
              borderColor: '#1976d2',
              backgroundColor: 'rgba(25, 118, 210, .10)',
              borderWidth: 2,
              pointRadius: props.points.length > 14 ? 2 : 4,
              pointHitRadius: 18,
              pointHoverRadius: 6,
              tension: 0,
              fill: true,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          interaction: { mode: 'nearest', intersect: false },
          onClick: (event, _elements, instance) => {
            const nearest = instance.getElementsAtEventForMode(
              event,
              'nearest',
              { axis: 'x', intersect: false },
              false,
            )
            if (nearest[0]) emit('select', props.points[nearest[0].index])
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: { label: (context) => props.format(Math.round(context.parsed.y * 100)) },
            },
          },
          scales: {
            x: {
              grid: { display: false },
              ticks: { maxTicksLimit: 6, maxRotation: 0, color: '#657588' },
            },
            y: {
              beginAtZero: true,
              ticks: {
                maxTicksLimit: 5,
                color: '#657588',
                // 跟著首頁的金額格式（顯示幣別、隱藏金額）；整數刻度省略 .00
                callback: (value) =>
                  props.format(Math.round(Number(value) * 100)).replace(/\.00$/, ''),
              },
            },
          },
        },
      })
    }

    onMounted(renderChart)
    onBeforeUnmount(() => chart?.destroy())
    watch(
      () => [props.points, props.mode, props.format],
      () => nextTick(renderChart),
    )
    watch(
      () => props.active,
      (active) => {
        if (active) nextTick(() => chart?.resize())
      },
    )

    return () => (
      <div className="chart-frame">
        <canvas ref={bind(canvas)} aria-label="每日收入折線圖，點擊資料點查看金額" role="img" />
      </div>
    )
  },
  {
    name: 'IncomeTrendChart',
    props: { format: displayAud, points: undefined, mode: undefined, active: false },
  },
)
