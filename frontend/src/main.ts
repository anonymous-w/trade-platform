import { createApp } from 'vue'
import {installUi} from './ui'
import 'element-plus/dist/index.css'
import './style.css'
import './theme.css'
import App from './App.vue'
import router from './router'
const app=createApp(App)
installUi(app)
app.use(router).mount('#app')
