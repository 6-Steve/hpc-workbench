/**
 * 「squeue 读不出来」时到底该说什么。
 *
 * 真实案例（2026-12-17，登录节点）：
 *   $ squeue --me --json
 *   exit=0
 *   JSON errors: function 0x7f389ee33ae0 failed
 *   stderr: squeue: error: slurm_persist_conn_open_without_init: failed to open
 *           persistent connection to host:localhost:6819: Connection refused
 *           squeue: error: DBD_GET_QOS failure: Connection refused
 *
 * 只读 JSON 的结论是一句"调度器返回错误：function 0x7f389ee33ae0 failed"——
 * 用户既看不出是集群侧挂了，也不知道该等还是该改配置。
 */
import { describe, expect, it } from 'vitest'
import { explainSlurmFailure } from '../../src/main/adapters/slurm-errors'

const REAL_STDERR = [
  'squeue: error: slurm_persist_conn_open_without_init: failed to open persistent connection to host:localhost:6819: Connection refused',
  'squeue: error: Sending PersistInit msg: Connection refused',
  'squeue: error: Sending PersistInit msg: Connection refused',
  'squeue: error: DBD_GET_QOS failure: Connection refused',
  'squeue: error: load_prereqs_funcname: loading QOS for parser 0x55a942303080 failed[111]: Connection refused'
].join('\n')

describe('explainSlurmFailure', () => {
  it('slurmdbd 拒绝连接：说清是集群侧、点出 host:port、给下一步', () => {
    const text = explainSlurmFailure(REAL_STDERR, 'function 0x7f389ee33ae0 failed')
    expect(text).toBeTruthy()
    expect(text).toContain('slurmdbd')
    expect(text).toContain('localhost:6819')
    expect(text).toContain('集群侧')
    // 不能把"集群挂了"说成"解析失败/配置错"
    expect(text).not.toContain('function 0x')
  })

  it('slurmctld 联系不上也能认（另一种常见集群侧故障）', () => {
    const text = explainSlurmFailure('squeue: error: Unable to contact slurm controller (connect failure)')
    expect(text).toContain('slurmctld')
  })

  it('调度器忙到超时：给"稍后再试"而不是报错处理', () => {
    const text = explainSlurmFailure('squeue: error: Slurm controller not responding, sleeping and retrying; Socket timed out on send/recv operation')
    expect(text).toContain('超时')
  })

  it('认不出来就返回 null，交给调用方原有兜底——不猜', () => {
    expect(explainSlurmFailure('')).toBeNull()
    expect(explainSlurmFailure('squeue: error: something completely unknown')).toBeNull()
    expect(explainSlurmFailure('', 'function 0x7f389ee33ae0 failed')).toBeNull()
  })
})
