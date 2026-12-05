export interface SendTarget {
  conversationPath: string;
  releaseSelectedFile: boolean;
}

export function resolveSendTarget(args: {
  selectedFilePath: string;
  tempChatMode: boolean;
}): SendTarget {
  if (!args.tempChatMode) {
    return { conversationPath: args.selectedFilePath, releaseSelectedFile: false };
  }
  return { conversationPath: '', releaseSelectedFile: args.selectedFilePath !== '' };
}
