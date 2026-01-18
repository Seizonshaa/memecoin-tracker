import React, { useState, useEffect, useRef } from 'react';
import { Activity, TrendingUp, TrendingDown, Clock, Brain, AlertCircle, Loader2, ExternalLink } from 'lucide-react';

export default function App() {
  const [wallet, setWallet] = useState('');
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [sessionStart, setSessionStart] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [lastCheck, setLastCheck] = useState(null);
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [error, setError] = useState(null);
  const monitoringInterval = useRef(null);
  const processedSigs = useRef(new Set());

  useEffect(() => {
    if (!isSessionActive || !wallet) {
      if (monitoringInterval.current) {
        clearInterval(monitoringInterval.current);
      }
      return;
    }

    setIsMonitoring(true);
    setError(null);

    const monitorTransactions = async () => {
      try {
        setLastCheck(new Date());
        
        const response = await fetch('https://mainnet.helius-rpc.com/?api-key=1b8b1850-efcb-4a25-a521-f5065956163a', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'getSignaturesForAddress',
            params: [
              wallet,
              {
                limit: 10
              }
            ]
          })
        });

        const data = await response.json();
        
        if (data.error) {
          throw new Error(data.error.message);
        }

        if (data.result && data.result.length > 0) {
          for (const sig of data.result.slice(0, 5)) {
            const signature = sig.signature;
            
            if (processedSigs.current.has(signature)) continue;
            
            const txTime = new Date(sig.blockTime * 1000);
            if (txTime < sessionStart) continue;

            const txResponse = await fetch('https://mainnet.helius-rpc.com/?api-key=1b8b1850-efcb-4a25-a521-f5065956163a', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method: 'getTransaction',
                params: [
                  signature,
                  {
                    encoding: 'jsonParsed',
                    maxSupportedTransactionVersion: 0
                  }
                ]
              })
            });

            const txData = await txResponse.json();
            
            if (txData.result) {
              const parsed = parseTransaction(txData.result, signature, txTime);
              if (parsed) {
                processedSigs.current.add(signature);
                setTransactions(prev => {
                  if (prev.some(t => t.fullSignature === parsed.fullSignature)) return prev;
                  return [parsed, ...prev].sort((a, b) => b.timestamp - a.timestamp);
                });
              }
            }
          }
        }
      } catch (err) {
        console.error('Monitoring error:', err);
        setError('Error connecting to Helius RPC: ' + err.message);
      }
    };

    monitorTransactions();
    monitoringInterval.current = setInterval(monitorTransactions, 5000);

    return () => {
      if (monitoringInterval.current) {
        clearInterval(monitoringInterval.current);
      }
    };
  }, [isSessionActive, wallet, sessionStart]);

  const parseTransaction = (txData, signature, timestamp) => {
    try {
      const meta = txData.meta;
      if (!meta || meta.err) return null;

      const preBalances = meta.preBalances || [];
      const postBalances = meta.postBalances || [];
      
      if (preBalances.length === 0 || postBalances.length === 0) return null;

      const preSOL = preBalances[0] / 1e9;
      const postSOL = postBalances[0] / 1e9;
      const solDiff = postSOL - preSOL;

      if (Math.abs(solDiff) < 0.0001) return null;

      const isBuy = solDiff < 0;
      const type = isBuy ? 'BUY' : 'SELL';
      const solAmount = Math.abs(solDiff).toFixed(4);

      const preTokenBalances = meta.preTokenBalances || [];
      const postTokenBalances = meta.postTokenBalances || [];
      
      let tokenSymbol = 'TOKEN';
      let tokenAmount = '0';

      for (const postToken of postTokenBalances) {
        const preToken = preTokenBalances.find(t => t.accountIndex === postToken.accountIndex);
        const preAmount = preToken ? parseFloat(preToken.uiTokenAmount.uiAmountString || 0) : 0;
        const postAmount = parseFloat(postToken.uiTokenAmount.uiAmountString || 0);
        
        if (Math.abs(postAmount - preAmount) > 0) {
          tokenAmount = Math.abs(postAmount - preAmount).toFixed(2);
          const mint = postToken.mint;
          tokenSymbol = mint.substring(0, 4) + '...' + mint.substring(mint.length - 4);
          break;
        }
      }

      return {
        id: Date.now() + Math.random(),
        timestamp,
        type,
        token: tokenSymbol,
        amount: tokenAmount,
        solAmount,
        signature: signature.substring(0, 8) + '...' + signature.substring(signature.length - 6),
        fullSignature: signature,
        blockTime: timestamp
      };
    } catch (err) {
      console.error('Parse error:', err);
      return null;
    }
  };

  const startSession = async () => {
    if (!wallet) {
      alert('Please enter your Solana wallet address first');
      return;
    }

    if (wallet.length < 32 || wallet.length > 44) {
      alert('Invalid Solana wallet address');
      return;
    }

    setIsSessionActive(true);
    setSessionStart(new Date());
    setTransactions([]);
    setError(null);
    processedSigs.current.clear();
  };

  const endSession = () => {
    setIsSessionActive(false);
    setIsMonitoring(false);
    if (monitoringInterval.current) {
      clearInterval(monitoringInterval.current);
    }
  };

  const connectPhantom = async () => {
    setIsConnecting(true);
    try {
      if (window.solana && window.solana.isPhantom) {
        const response = await window.solana.connect();
        setWallet(response.publicKey.toString());
      } else {
        alert('Phantom wallet not found! Install it from phantom.app or enter your wallet address manually.');
      }
    } catch (err) {
      console.error('Connection failed:', err);
      alert('Failed to connect: ' + err.message);
    }
    setIsConnecting(false);
  };

  const generateReport = () => {
    if (transactions.length === 0) return null;

    const buys = transactions.filter(t => t.type === 'BUY');
    const sells = transactions.filter(t => t.type === 'SELL');
    const avgTimeBetweenTrades = transactions.length > 1 
      ? (transactions[0].timestamp - transactions[transactions.length - 1].timestamp) / (transactions.length - 1) / 1000 / 60
      : 0;

    const quickSells = transactions.filter((t, i) => {
      if (t.type === 'SELL' && i < transactions.length - 1) {
        const laterBuys = transactions.slice(i + 1);
        const matchingBuy = laterBuys.find(prev => prev.type === 'BUY' && prev.token === t.token);
        if (matchingBuy) {
          const timeDiff = (t.timestamp - matchingBuy.timestamp) / 1000 / 60;
          return timeDiff < 5;
        }
      }
      return false;
    });

    const sessionDurationMins = (Date.now() - sessionStart) / 1000 / 60;
    const fomoScore = buys.length > 2 ? Math.min(100, (buys.length / sessionDurationMins) * 20) : 0;
    
    const totalSOLSpent = buys.reduce((sum, t) => sum + parseFloat(t.solAmount || 0), 0);
    const totalSOLReceived = sells.reduce((sum, t) => sum + parseFloat(t.solAmount || 0), 0);
    const netSOL = totalSOLReceived - totalSOLSpent;

    return {
      totalTrades: transactions.length,
      buys: buys.length,
      sells: sells.length,
      avgTimeBetweenTrades: avgTimeBetweenTrades.toFixed(1),
      quickSells: quickSells.length,
      fomoScore: fomoScore.toFixed(0),
      sessionDuration: sessionDurationMins.toFixed(1),
      netSOL: netSOL.toFixed(4),
      totalSOLSpent: totalSOLSpent.toFixed(4),
      totalSOLReceived: totalSOLReceived.toFixed(4)
    };
  };

  const report = !isSessionActive && sessionStart && transactions.length > 0 ? generateReport() : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-900 via-black to-pink-900 text-white p-6">
      <div className="max-w-6xl mx-auto">
        <div className="text-center mb-8">
          <h1 className="text-4xl font-bold mb-2 bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
            Solana Memecoin Session Tracker
          </h1>
          <p className="text-gray-400">Real-time blockchain monitoring of your trading psychology</p>
        </div>

        <div className="bg-gray-900/50 backdrop-blur-sm rounded-xl p-6 mb-6 border border-purple-500/20">
          <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
            <Activity className="w-5 h-5" />
            Wallet Connection
          </h2>
          <div className="flex gap-3">
            <input
              type="text"
              placeholder="Enter Solana wallet address"
              value={wallet}
              onChange={(e) => setWallet(e.target.value.trim())}
              disabled={isSessionActive}
              className="flex-1 bg-gray-800 rounded-lg px-4 py-3 border border-gray-700 focus:border-purple-500 focus:outline-none disabled:opacity-50 font-mono text-sm"
            />
            <button
              onClick={connectPhantom}
              disabled={isSessionActive || isConnecting}
              className="bg-purple-600 hover:bg-purple-700 px-6 py-3 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isConnecting ? 'Connecting...' : 'Connect Phantom'}
            </button>
          </div>
          {wallet && (
            <div className="mt-3 text-sm text-green-400">
              ✓ Wallet: {wallet.substring(0, 8)}...{wallet.substring(wallet.length - 6)}
            </div>
          )}
        </div>

        <div className="bg-gray-900/50 backdrop-blur-sm rounded-xl p-6 mb-6 border border-purple-500/20">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-xl font-semibold mb-1">Trading Session</h2>
              {isSessionActive && (
                <>
                  <p className="text-sm text-gray-400">
                    Started {sessionStart?.toLocaleTimeString()}
                  </p>
                  {isMonitoring && (
                    <div className="flex items-center gap-2 mt-2">
                      <Loader2 className="w-4 h-4 animate-spin text-green-400" />
                      <span className="text-sm text-green-400">Monitoring blockchain...</span>
                    </div>
                  )}
                  {lastCheck && (
                    <p className="text-xs text-gray-500 mt-1">
                      Last checked: {lastCheck.toLocaleTimeString()}
                    </p>
                  )}
                </>
              )}
              {error && (
                <p className="text-sm text-red-400 mt-2">⚠️ {error}</p>
              )}
            </div>
            <div className="flex gap-3">
              {!isSessionActive ? (
                <button
                  onClick={startSession}
                  disabled={!wallet}
                  className="bg-green-600 hover:bg-green-700 px-8 py-3 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  <Activity className="w-5 h-5" />
                  Start Session
                </button>
              ) : (
                <button
                  onClick={endSession}
                  className="bg-red-600 hover:bg-red-700 px-8 py-3 rounded-lg font-semibold transition flex items-center gap-2"
                >
                  <Activity className="w-5 h-5" />
                  End Session
                </button>
              )}
            </div>
          </div>
        </div>

        {isSessionActive && (
          <div className="bg-gray-900/50 backdrop-blur-sm rounded-xl p-6 mb-6 border border-purple-500/20">
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
              <Clock className="w-5 h-5" />
              Live Transactions ({transactions.length})
            </h2>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {transactions.length === 0 ? (
                <div className="text-center text-gray-500 py-8">
                  <AlertCircle className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>Waiting for transactions...</p>
                  <p className="text-sm mt-2">Make a trade and it will appear here</p>
                </div>
              ) : (
                transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className={`flex items-center justify-between p-4 rounded-lg ${
                      tx.type === 'BUY' ? 'bg-green-900/20 border border-green-500/30' : 'bg-red-900/20 border border-red-500/30'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {tx.type === 'BUY' ? (
                        <TrendingUp className="w-5 h-5 text-green-400" />
                      ) : (
                        <TrendingDown className="w-5 h-5 text-red-400" />
                      )}
                      <div>
                        <div className="font-semibold">{tx.type} {tx.token}</div>
                        <div className="text-sm text-gray-400">
                          {tx.amount} tokens • {tx.solAmount} SOL
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm text-gray-400">
                        {tx.timestamp.toLocaleTimeString()}
                      </div>
                      
                        href={`https://solscan.io/tx/${tx.fullSignature}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-purple-400 hover:text-purple-300 font-mono flex items-center gap-1 justify-end mt-1"
                      >
                        {tx.signature}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {report && (
          <div className="bg-gradient-to-br from-purple-900/50 to-pink-900/50 backdrop-blur-sm rounded-xl p-6 border border-purple-500/30">
            <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
              <Brain className="w-6 h-6" />
              Session Report
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
              <div className="bg-black/30 rounded-lg p-4">
                <div className="text-gray-400 text-sm mb-1">Total Trades</div>
                <div className="text-3xl font-bold">{report.totalTrades}</div>
              </div>
              <div className="bg-black/30 rounded-lg p-4">
                <div className="text-gray-400 text-sm mb-1">Duration</div>
                <div className="text-3xl font-bold">{report.sessionDuration}m</div>
              </div>
              <div className="bg-black/30 rounded-lg p-4">
                <div className="text-gray-400 text-sm mb-1">Net SOL</div>
                <div className={`text-3xl font-bold ${parseFloat(report.netSOL) >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                  {report.netSOL}
                </div>
              </div>
              <div className="bg-black/30 rounded-lg p-4">
                <div className="text-gray-400 text-sm mb-1">Avg Time/Trade</div>
                <div className="text-3xl font-bold">{report.avgTimeBetweenTrades}m</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="bg-green-900/20 border border-green-500/30 rounded-lg p-4">
                <div className="flex items-center gap-2 mb-2">
                  <TrendingUp className="w-5 h-5 text-green-400" />
                  <span className="font-semibold">Buys</span>
                </div>
                <div className="text-2xl font-bold">{report.buys}</div>
                <div className="text-sm text-gray-400 mt-1">{report.totalSOLSpent} SOL spent</div>
              </div>
              <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-4">
                <div className="flex items-center gap-2 mb-2">
                  <TrendingDown className="w-5 h-5 text-red-400" />
                  <span className="font-semibold">Sells</span>
                </div>
                <div className="text-2xl font-bold">{report.sells}</div>
                <div className="text-sm text-gray-400 mt-1">{report.totalSOLReceived} SOL received</div>
              </div>
            </div>

            <div className="bg-black/30 rounded-lg p-6">
              <h3 className="text-xl font-semibold mb-4">Behavioral Insights</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span>Quick Panic Sells</span>
                  <span className={`font-bold ${report.quickSells > 2 ? 'text-red-400' : 'text-green-400'}`}>
                    {report.quickSells}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>FOMO Score</span>
                  <div className="flex items-center gap-2">
                    <div className="w-32 bg-gray-700 rounded-full h-2">
                      <div
                        className="bg-gradient-to-r from-yellow-400 to-red-500 h-2 rounded-full"
                        style={{ width: `${report.fomoScore}%` }}
                      />
                    </div>
                    <span className="font-bold">{report.fomoScore}/100</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}