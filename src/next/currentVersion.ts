/** 還沒搬到 React 的功能，開啟目前（Vue）版本的對應頁面。登入與訪客資料共用，不需重新登入。 */
export function openCurrent(view: string) {
  location.assign(`/app?view=${encodeURIComponent(view)}`)
}
