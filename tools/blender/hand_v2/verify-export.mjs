// Only serve the test resources over an ephemeral loopback port.
import {readFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {execFile} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {compare} from './compare.mjs'
const read=path=>readFileSync(new URL(path,import.meta.url))
const assets={
  '/hand':read('../../../public/models/asl_hand_v2.glb'),
  '/palette':read('../../../public/models/asl_hand_v2.colors.json'),
  '/ref':read('verification/reference.json'),
  '/xyz':read('verification/positions.bin'),
}
if(!process.argv.includes('--browser')){
  await compare(Uint8Array.from(assets['/hand']).buffer,JSON.parse(assets['/ref']),
    new Float32Array(Uint8Array.from(assets['/xyz']).buffer),JSON.parse(assets['/palette']))
}else{
  const three='../../../node_modules/three/'
  for(const path of ['build/three.module.js','build/three.core.js','examples/jsm/loaders/GLTFLoader.js','examples/jsm/utils/BufferGeometryUtils.js','examples/jsm/utils/SkeletonUtils.js'])
    assets['/'+path]=read(three+path)
  assets['/compare.mjs']=read('compare.mjs')
  assets['/']=read('verify.html')
  const server=createServer((req,res)=>{
    if(!Object.hasOwn(assets,req.url)){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',req.url==='/'?'text/html':req.url.endsWith('js')?'text/javascript':'application/octet-stream')
    res.end(assets[req.url])
  })
  // Launch a fresh Chrome profile on the same host as the local test server.
  server.listen(0,'127.0.0.1',()=>{
    const url='http://127.0.0.1:'+server.address().port
    const profile=mkdtempSync(join(tmpdir(),'ASL-hand-test-'))
    execFile(process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      ['--headless','--disable-background-networking','--no-first-run','--disable-extensions',
       '--user-data-dir='+profile,'--virtual-time-budget=20000','--dump-dom',url],
      {timeout:60000,windowsHide:true},(error,html,log)=>{
        server.close()
        console.log(html)
        if(error || !html.includes('<body>PASS {')){
          console.error(error,log.slice(-800))
          process.exitCode=1
        }
      })
  })
}
