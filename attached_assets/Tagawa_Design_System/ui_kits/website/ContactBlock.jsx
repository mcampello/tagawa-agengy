/* global React */
const { useState } = React;

function ContactBlock() {
  const [sent, setSent] = useState(false);
  const [form, setForm] = useState({name:'', email:'', msg:''});
  const inp = {
    background:'var(--tg-paper)', border:'1px solid var(--stroke-1)',
    borderRadius:4, padding:'12px 14px',
    fontFamily:'var(--font-sans)', fontSize:14, color:'var(--fg-1)',
    outline:'none', width:'100%', boxSizing:'border-box',
  };
  const lab = {
    fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
    letterSpacing:'0.18em', textTransform:'uppercase',
    color:'var(--fg-3)', marginBottom:8, display:'block',
  };
  return (
    <section id="contact" style={{
      padding:'clamp(80px,10vw,140px) clamp(20px,4vw,48px)',
      maxWidth:1280, margin:'0 auto',
      display:'grid', gridTemplateColumns:'5fr 7fr',
      gap:'clamp(32px,6vw,96px)',
    }}>
      <div>
        <div style={{
          fontFamily:'var(--font-sans)', fontSize:11, fontWeight:500,
          letterSpacing:'0.22em', textTransform:'uppercase', color:'var(--fg-3)',
          marginBottom:24,
        }}>Contato</div>
        <h2 style={{
          fontFamily:'var(--font-serif)', fontSize:'clamp(36px,4.5vw,60px)',
          fontWeight:500, letterSpacing:'-0.01em', lineHeight:1.05,
          margin:0, color:'var(--fg-1)',
        }}>
          Vamos conversar<br/>
          <em style={{color:'var(--tg-red)', fontWeight:400}}>sem pressa.</em>
        </h2>
        <div style={{marginTop:36, fontFamily:'var(--font-sans)', fontSize:14, color:'var(--fg-2)', lineHeight:1.6}}>
          <div>Rua Harmonia, 312 · Vila Madalena</div>
          <div>São Paulo · SP</div>
          <div style={{marginTop:16}}>
            <a href="#" style={{color:'var(--tg-red)'}}>ola@tagawa.com.br</a>
          </div>
        </div>
      </div>

      {sent ? (
        <div style={{
          background:'var(--bg-2)', border:'1px solid var(--stroke-1)',
          borderRadius:6, padding:'48px 40px',
          display:'flex', flexDirection:'column', justifyContent:'center',
        }}>
          <div style={{
            fontFamily:'var(--font-serif)', fontStyle:'italic',
            fontSize:32, lineHeight:1.2, color:'var(--fg-1)',
          }}>Obrigado, {form.name || 'amigo'}.</div>
          <div style={{marginTop:14, color:'var(--fg-3)', fontFamily:'var(--font-sans)', fontSize:14}}>
            Respondemos em até três dias úteis.
          </div>
          <button onClick={()=>{setSent(false);setForm({name:'',email:'',msg:''})}} style={{
            marginTop:28, alignSelf:'flex-start',
            background:'transparent', border:'1px solid var(--fg-1)', color:'var(--fg-1)',
            fontFamily:'var(--font-sans)', fontSize:13, fontWeight:500,
            padding:'10px 20px', borderRadius:6, cursor:'pointer',
          }}>Enviar outra</button>
        </div>
      ) : (
        <form onSubmit={(e)=>{e.preventDefault(); setSent(true);}} style={{
          display:'grid', gridTemplateColumns:'1fr 1fr', gap:20,
        }}>
          <label>
            <span style={lab}>Nome</span>
            <input style={inp} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/>
          </label>
          <label>
            <span style={lab}>E-mail</span>
            <input style={inp} type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})}/>
          </label>
          <label style={{gridColumn:'span 2'}}>
            <span style={lab}>Como podemos ajudar?</span>
            <textarea rows={5} style={{...inp, resize:'vertical'}} value={form.msg} onChange={e=>setForm({...form,msg:e.target.value})}/>
          </label>
          <div style={{gridColumn:'span 2', display:'flex', justifyContent:'space-between', alignItems:'center', marginTop:8}}>
            <span style={{fontFamily:'var(--font-serif)', fontStyle:'italic', fontSize:14, color:'var(--fg-3)'}}>
              Respondemos pessoalmente.
            </span>
            <button type="submit" style={{
              background:'var(--tg-red)', color:'var(--tg-cream-soft)',
              fontFamily:'var(--font-sans)', fontWeight:500, fontSize:14,
              border:0, borderRadius:6, padding:'14px 28px', cursor:'pointer',
            }}>Enviar mensagem</button>
          </div>
        </form>
      )}
    </section>
  );
}

window.ContactBlock = ContactBlock;
