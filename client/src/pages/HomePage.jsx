import ChatInput from '../components/ChatInput';
import ChatWindow from '../components/ChatWindow';

export default function HomePage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ChatWindow />
      <ChatInput />
    </div>
  );
}
