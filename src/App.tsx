import React, { useState, useRef, useEffect } from 'react';
import { Settings, Dices, MoreVertical, Brain, Zap, Folder, Mic, Paperclip, Send, Bot, User, FileText, Image as ImageIcon, Loader2, Link2, X } from 'lucide-react';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import Markdown from 'react-markdown';
import { motion, AnimatePresence } from 'motion/react';

// Initialize Gemini Client
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

interface FileData {
  id: string;
  name: string;
  mimeType: string;
  data: string; // base64
}

interface Message {
  id: string;
  role: 'user' | 'model';
  content: string;
  confidence?: string;
  parameters?: string;
  files?: FileData[];
}

const responseSchema = {
  type: Type.OBJECT,
  properties: {
    solution: {
      type: Type.STRING,
      description: "The detailed solution or answer to the user's prompt in markdown."
    },
    confidence: {
      type: Type.STRING,
      description: "A confidence percentage (e.g. '95%') indicating how confident you are in this solution."
    },
    parameters: {
      type: Type.STRING,
      description: "Any relevant parameters, technical specs, or model settings used to formulate this. E.g. '(temp=0.7)'"
    }
  },
  required: ["solution", "confidence", "parameters"]
};

export default function App() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [pendingFiles, setPendingFiles] = useState<FileData[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const lastModelMsg = messages.slice().reverse().find(m => m.role === 'model');
  const latestConfidence = lastModelMsg?.confidence || "--%";
  const latestParameters = lastModelMsg?.parameters || "Waiting for interaction...";

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, pendingFiles]);

  const handleFileClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.length) return;
    const newFiles = Array.from(e.target.files);
    
    const processedFiles: FileData[] = await Promise.all(
      newFiles.map(file => new Promise<FileData>((resolve) => {
         const reader = new FileReader();
         reader.onloadend = () => {
           let base64String = '';
           if (typeof reader.result === 'string') {
               base64String = reader.result.split(',')[1];
           }
           resolve({
             id: Math.random().toString(36).substring(7),
             name: file.name,
             mimeType: file.type || 'application/octet-stream',
             data: base64String
           });
         };
         reader.readAsDataURL(file);
      }))
    );
    setPendingFiles(prev => [...prev, ...processedFiles]);
    
    // Clear input
    if (fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };

  const removePendingFile = (id: string) => {
    setPendingFiles(prev => prev.filter(f => f.id !== id));
  };

  const startRecording = () => {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (!SpeechRecognition) {
         alert("Speech recognition is not supported in this browser.");
         return;
      }
      const recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onstart = () => setIsRecording(true);
      recognition.onresult = (event: any) => {
         const transcript = event.results[0][0].transcript;
         setInputValue(prev => prev + (prev ? ' ' : '') + transcript);
      };
      recognition.onerror = (event: any) => {
         console.error(event.error);
         setIsRecording(false);
      };
      recognition.onend = () => setIsRecording(false);
      
      recognition.start();
  };

  const handleSubmit = async () => {
    if ((!inputValue.trim() && pendingFiles.length === 0) || isLoading) return;

    const userMsg: Message = {
      id: Math.random().toString(36).substring(7),
      role: 'user',
      content: inputValue,
      files: pendingFiles.length > 0 ? [...pendingFiles] : undefined
    };

    const currentHistory = [...messages, userMsg];
    setMessages(currentHistory);
    setInputValue('');
    setPendingFiles([]);
    setIsLoading(true);

    try {
      const contentsObj = currentHistory.filter(m => m.content || (m.files && m.files.length > 0)).map(msg => {
        const parts: any[] = [];
        if (msg.role === 'user') {
          if (msg.files && msg.files.length > 0) {
            msg.files.forEach(f => {
              parts.push({ inlineData: { mimeType: f.mimeType, data: f.data } });
            });
          }
          if (msg.content) {
            parts.push({ text: msg.content });
          } else {
             parts.push({ text: "Please process the attached file(s)." });
          }
        } else {
          parts.push({ text: JSON.stringify({
             solution: msg.content,
             confidence: msg.confidence,
             parameters: msg.parameters
          }) });
        }
        return {
          role: msg.role,
          parts: parts
        };
      });

      const response = await ai.models.generateContent({
        model: "gemini-3.1-pro-preview",
        contents: contentsObj,
        config: {
          responseMimeType: "application/json",
          responseSchema: responseSchema,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          systemInstruction: "You are Autogenesis, an advanced open-source codebase agent. Analyze the user's request and provide a comprehensive solution. Include a realistic confidence score and technical parameters involved. Output must be valid JSON matching the schema."
        }
      });

      const jsonTxt = response.text || "{}";
      let data;
      try {
          data = JSON.parse(jsonTxt);
      } catch (e) {
          // fallback if response isn't strict JSON
          console.error("Failed to parse JSON response:", e);
          data = {
              solution: jsonTxt,
              confidence: "Unknown",
              parameters: "Fallback"
          };
      }

      const botMsg: Message = {
        id: Math.random().toString(36).substring(7),
        role: 'model',
        content: data.solution || jsonTxt,
        confidence: data.confidence,
        parameters: data.parameters
      };

      setMessages(prev => [...prev, botMsg]);
    } catch (error) {
      console.error(error);
      const errorMsg: Message = {
        id: Math.random().toString(36).substring(7),
        role: 'model',
        content: "Sorry, I encountered an error while processing your request. Please try again.\n\nError: " + (error as Error).message,
        confidence: "0%",
        parameters: "Error State"
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="flex h-screen w-full box-border gap-4 p-4 overflow-hidden bg-transparent">
      {/* Sidebar */}
      <div className="glass-panel w-[260px] flex flex-col shrink-0 flex-shrink-0 z-10 transition-transform duration-300">
         {/* Sidebar contents */}
          <div className="p-5 flex-1 overflow-y-auto">
              <div className="flex items-center gap-3 mb-6 mt-2">
                <div className="bg-white p-1 rounded-md">
                  <Dices size={20} className="text-black" />
                </div>
                <h2 className="text-xl font-bold text-white tracking-wide">Control Panel</h2>
              </div>
              
              <div className="bg-[rgba(255,255,255,0.05)] rounded-lg p-3 flex items-center gap-3 mb-8 border border-[var(--glass-border)]">
                <div className="w-2.5 h-2.5 rounded-full bg-[var(--accent-cyan)] shadow-[0_0_8px_var(--accent-cyan)] ml-1"></div>
                <span className="text-white font-medium ml-2">Engine Ready</span>
              </div>

              <div className="flex items-center gap-3 mb-6">
                <Settings size={24} className="text-white opacity-80" />
                <h2 className="text-xl font-bold text-white tracking-wide">Workflow Settings</h2>
              </div>

              <div className="bg-[rgba(255,255,255,0.03)] rounded-lg p-5 mb-6 border border-[var(--glass-border)] shadow-inner flex flex-col gap-4">
                <div>
                  <div className="text-[11px] text-[var(--text-dim)] uppercase tracking-[1px] mb-1 font-semibold">Confidence Score</div>
                  <div className="text-[28px] font-bold text-[var(--accent-cyan)]">{latestConfidence}</div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--text-dim)] uppercase tracking-[1px] mb-1 font-semibold">AI Parameters</div>
                  <div className="text-[12px] font-bold text-[var(--accent-purple)] leading-relaxed break-all">{latestParameters}</div>
                </div>
              </div>

              <label className="flex items-center gap-3 mb-6 px-1 cursor-pointer group flex-wrap">
                <div className="relative flex items-center justify-center">
                   <input type="checkbox" className="peer appearance-none w-5 h-5 rounded border border-gray-500 bg-gray-800 checked:bg-blue-500 checked:border-blue-500 transition-all" defaultChecked={false} />
                   <svg className="absolute w-3.5 h-3.5 text-white opacity-0 peer-checked:opacity-100 transition-opacity pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                     <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/>
                   </svg>
                </div>
                <Folder size={18} className="text-yellow-400 group-hover:text-yellow-300 transition-colors" />
                <span className="text-[14px] font-medium text-gray-200 group-hover:text-white transition-colors">Enable Codebase Indexing</span>
              </label>

              <div className="bg-[rgba(255,255,255,0.03)] rounded-lg p-4 flex items-center gap-3 text-[13px] text-[var(--text-dim)] border border-[var(--glass-border)]">
                <Zap size={18} className="text-yellow-400 shrink-0" />
                Fast mode - indexing disabled
              </div>
          </div>
      </div>

      {/* Main Area */}
      <div className="glass-panel flex-1 flex flex-col h-full overflow-hidden relative">
         {/* Content area */}
         <div className="flex-1 overflow-y-auto custom-scrollbar relative px-6 md:px-12 py-8 flex flex-col scroll-smooth">
            {messages.length === 0 && (
               <div className="max-w-5xl mx-auto w-full mb-12 animate-in fade-in zoom-in-95 duration-500">
                  {/* Banner */}
                  <div className="relative overflow-hidden rounded-3xl bg-[rgba(255,255,255,0.03)] border border-[var(--glass-border)] p-1 mb-8 shadow-2xl">
                     <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0IiBoZWlnaHQ9IjQiPgo8cmVjdCB3aWR0aD0iNCIgaGVpZ2h0PSI0IiBmaWxsPSIjZmZmIiBmaWxsLW9wYWNpdHk9IjAuMDUiLz4KPC9zdmc+')] opacity-20"></div>
                     <div className="relative flex flex-col items-center justify-center py-24 text-center px-4">
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-3/4 h-3/4 bg-[var(--accent-cyan)]/20 blur-[100px] rounded-full mix-blend-screen pointer-events-none"></div>
                        <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-7xl font-extrabold text-gradient drop-shadow-xl tracking-wide w-full max-w-full mb-8 flex flex-wrap justify-center items-center gap-2 md:gap-4 relative z-10 px-4 py-2 text-center text-balance overflow-visible">
                           <span>Autogenesis</span>
                           <Link2 className="text-[var(--accent-purple)]/50 absolute -right-6 md:-right-12 top-2 hidden sm:block" size={24} />
                        </h1>
                        <h2 className="text-lg md:text-xl lg:text-2xl font-bold text-[var(--accent-cyan)] tracking-[0.1em] md:tracking-[0.2em] mb-8 relative z-10 w-full max-w-full text-center px-2 text-balance leading-snug">OPEN-SOURCE CODE AGENT</h2>
                        <p className="text-[10px] sm:text-xs md:text-[13px] font-semibold text-[var(--text-dim)] tracking-[0.05em] sm:tracking-[0.1em] flex items-center justify-center flex-wrap gap-1 sm:gap-2 md:gap-3 uppercase relative z-10 text-center mx-auto max-w-full leading-relaxed px-2">
                           <Zap size={14} className="text-[var(--accent-cyan)] fill-[var(--accent-cyan)] shrink-0 hidden sm:block" />
                           <span className="text-center w-full sm:w-auto">Data Intelligence Lab @ HKU</span>
                           <span className="text-[var(--text-dim)]/50 hidden sm:inline">•</span>
                           <span className="text-center w-full sm:w-auto opacity-80 mt-1 sm:mt-0">Revolutionizing Research Reproducibility</span>
                           <Zap size={14} className="text-[var(--accent-cyan)] fill-[var(--accent-cyan)] shrink-0 hidden sm:block" />
                        </p>
                     </div>
                  </div>

                  {/* Secondary Banner */}
                  <div className="rounded-3xl glass-panel p-10 flex items-center justify-center shadow-xl relative overflow-hidden">
                     <div className="absolute right-10 top-10 flex gap-2">
                        <div className="w-3 h-3 rounded-full bg-[var(--accent-cyan)] blur-[2px]"></div>
                        <div className="w-3 h-3 rounded-full bg-blue-500 blur-[2px]"></div>
                        <div className="w-3 h-3 rounded-full bg-[var(--accent-purple)] blur-[2px]"></div>
                     </div>
                     <div className="flex items-center gap-6 relative z-10">
                        <Brain className="text-[var(--accent-cyan)] drop-shadow-[0_0_15px_rgba(0,242,255,0.5)]" size={40} />
                        <h2 className="text-2xl md:text-4xl font-semibold text-[var(--text-main)] tracking-tight text-center">Open Agentic Coding Platform</h2>
                     </div>
                  </div>
               </div>
            )}

            {/* Chat history */}
            <div className="max-w-4xl mx-auto w-full flex-1 flex flex-col gap-6 pb-48">
               <AnimatePresence>
                  {messages.map((msg, i) => (
                     <motion.div 
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.3 }}
                        key={msg.id} 
                        className={`flex gap-4 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                     >
                        {msg.role === 'model' && (
                           <div className="w-10 h-10 rounded-full bg-[rgba(255,255,255,0.05)] border border-[var(--glass-border)] flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(0,242,255,0.3)]">
                              <Bot size={20} className="text-[var(--accent-cyan)]" />
                           </div>
                        )}
                        
                        <div className={`flex flex-col gap-2 max-w-[85%] overflow-hidden ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                           {/* Files if user */}
                           {msg.role === 'user' && msg.files && msg.files.length > 0 && (
                              <div className="flex flex-wrap gap-2 justify-end">
                                 {msg.files.map(f => (
                                    <div key={f.id} className="flex items-center gap-2 bg-[rgba(157,80,187,0.2)] px-3 py-2 rounded-lg border border-[rgba(157,80,187,0.4)] max-w-xs">
                                       {f.mimeType.startsWith('image/') ? <ImageIcon size={14} className="text-[var(--text-main)] shrink-0"/> : <FileText size={14} className="text-[var(--text-main)] shrink-0"/>}
                                       <span className="text-[11px] text-[var(--text-main)] truncate">{f.name}</span>
                                    </div>
                                 ))}
                              </div>
                           )}

                           {/* Content box */}
                           {msg.content && (
                             <div className={`p-4 w-full ${msg.role === 'user' ? 'bubble-user text-[var(--text-main)] rounded-tr-sm' : 'bubble-ai text-[var(--text-main)] rounded-tl-sm shadow-xl'}`}>
                                {msg.role === 'user' ? (
                                   <p className="whitespace-pre-wrap text-[14px] leading-[1.5]">{msg.content}</p>
                                ) : (
                                   <div className="flex flex-col gap-4">
                                      <div className="markdown-body text-[14px] leading-relaxed relative z-0 w-full overflow-hidden">
                                         <Markdown>{msg.content}</Markdown>
                                      </div>
                                      <div className="mt-4 pt-4 border-t border-[var(--glass-border)] flex flex-wrap items-center gap-4">
                                         <div className="flex items-center gap-2 bg-[rgba(0,242,255,0.1)] border border-[rgba(0,242,255,0.2)] px-3 py-1.5 rounded-full">
                                            <div className="w-2 h-2 rounded-full bg-[var(--accent-cyan)] shadow-[0_0_8px_var(--accent-cyan)]"></div>
                                            <span className="text-xs font-mono text-[var(--accent-cyan)]">Confidence: {msg.confidence}</span>
                                         </div>
                                         {msg.parameters && (
                                            <div className="flex items-center gap-2 bg-[rgba(157,80,187,0.1)] border border-[rgba(157,80,187,0.2)] px-3 py-1.5 rounded-full">
                                               <Settings size={12} className="text-[var(--accent-purple)]" />
                                               <span className="text-xs font-mono text-[var(--accent-purple)] truncate max-w-[300px]">{msg.parameters}</span>
                                            </div>
                                         )}
                                      </div>
                                   </div>
                                )}
                             </div>
                           )}
                        </div>
                        
                        {msg.role === 'user' && (
                           <div className="w-10 h-10 rounded-full bg-[rgba(255,255,255,0.05)] border border-[var(--glass-border)] flex items-center justify-center shrink-0">
                              <User size={20} className="text-[var(--text-dim)]" />
                           </div>
                        )}
                     </motion.div>
                  ))}
                  
                  {isLoading && (
                     <motion.div 
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                        className="flex gap-4 justify-start"
                     >
                        <div className="w-10 h-10 rounded-full bg-[rgba(255,255,255,0.05)] border border-[var(--glass-border)] flex items-center justify-center shrink-0">
                           <Loader2 size={20} className="text-[var(--accent-cyan)] animate-spin" />
                        </div>
                        <div className="p-4 bubble-ai rounded-tl-sm flex items-center gap-3">
                           <div className="flex gap-1.5">
                              <div className="w-2 h-2 rounded-full bg-[var(--accent-purple)] animate-bounce" style={{ animationDelay: '0ms' }}></div>
                              <div className="w-2 h-2 rounded-full bg-[var(--accent-cyan)] animate-bounce" style={{ animationDelay: '150ms' }}></div>
                              <div className="w-2 h-2 rounded-full bg-[#00d4ff] animate-bounce" style={{ animationDelay: '300ms' }}></div>
                           </div>
                        </div>
                     </motion.div>
                  )}
               </AnimatePresence>
               <div ref={messagesEndRef} className="h-4 w-full" />
            </div>
         </div>

          {/* Fixed input area */}
         <div className="absolute bottom-0 left-0 w-full pt-10 pb-4 z-20 pointer-events-none rounded-b-[20px] bg-transparent">
            <div className="w-full mx-auto px-6 pointer-events-auto">
               
               {/* Pending Files Display */}
               {pendingFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-3">
                     {pendingFiles.map(file => (
                        <div key={file.id} className="group relative flex items-center gap-2 bg-[rgba(157,80,187,0.2)] pl-3 pr-8 py-1.5 rounded-full border border-[rgba(157,80,187,0.4)] shadow-lg max-w-[200px] animate-in fade-in slide-in-from-bottom-2">
                           {file.mimeType.startsWith('image/') ? <ImageIcon size={14} className="text-[var(--text-main)] shrink-0"/> : <FileText size={14} className="text-[var(--text-main)] shrink-0"/>}
                           <span className="text-[11px] text-[var(--text-main)] truncate font-medium">{file.name}</span>
                           <button 
                              onClick={() => removePendingFile(file.id)}
                              className="absolute right-2 text-[var(--text-dim)] hover:text-red-400 transition-colors p-1 bg-[rgba(255,255,255,0.1)] rounded-full shadow-sm"
                           >
                              <X size={12} />
                           </button>
                        </div>
                     ))}
                  </div>
               )}

               <div className="relative">
                  <div className="input-bar shadow-[0_20px_50px_rgba(0,0,0,0.5)] focus-within:border-[var(--accent-cyan)]/50 transition-colors flex flex-col gap-2 p-3">
                     
                     <input 
                        type="file" 
                        multiple 
                        className="hidden" 
                        ref={fileInputRef} 
                        onChange={handleFileChange} 
                     />

                     <textarea 
                        className="w-full bg-transparent border-none outline-none text-[var(--text-main)] resize-none max-h-[200px] min-h-[64px] py-1 px-1 custom-scrollbar text-[15px] placeholder-[var(--text-dim)]" 
                        placeholder={isRecording ? "Listening..." : "Search here or write your prompt..."}
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        onKeyDown={handleKeyDown}
                        disabled={isLoading}
                     />
                     
                     <div className="flex items-center justify-between mt-1">
                        <div className="flex items-center gap-2">
                           <button 
                              onClick={handleFileClick} 
                              className="icon-btn"
                              title="Attach file"
                           >
                              <Paperclip size={16} />
                           </button>
                           <button 
                              onClick={startRecording}
                              className={`icon-btn ${isRecording ? 'text-red-400 bg-red-400/10 animate-pulse' : ''}`}
                              title="Voice input"
                           >
                              <Mic size={16} />
                           </button>
                        </div>

                        <div className="flex items-center">
                           <button 
                              onClick={handleSubmit} 
                              disabled={(!inputValue.trim() && pendingFiles.length === 0) || isLoading}
                              className="icon-btn"
                              style={{ background: 'var(--accent-cyan)', color: '#000', fontWeight: 'bold' }}
                           >
                              <Send size={16} className="text-black" />
                           </button>
                        </div>
                     </div>
                  </div>
               </div>
               <div className="text-center mt-3 text-shadow-sm">
                  <p className="text-[11px] text-[var(--text-dim)] font-semibold tracking-wide">Designed by Aura &amp; Ant</p>
               </div>
            </div>
         </div>
      </div>
    </div>
  );
}

