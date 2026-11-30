package com.gba2apk.game;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
final class ExternalRecordFieldsProbe {
 public static void main(String[] args)throws Exception{
  ByteBuffer reference=ByteBuffer.wrap(Files.readAllBytes(Paths.get(args[0]))).order(ByteOrder.LITTLE_ENDIAN);
  int off=Integer.decode(args[1]),body=0x08000000+off+4;
  reference.position(off);int n=reference.getInt();
  Game g=new Game(new byte[0]);g.R[11]=body-4;
  NativeRecordCursor.header0(g);
  if(n!=10000||g.R[12]!=n||g.R[11]!=body)throw new AssertionError("cabecera");
  for(int i=0;i<n;i++){
   g.R[12]=n-i;
   NativeRecordCursor.row0(g);
   for(int reg:new int[]{0,1,5,6,7})if(g.R[reg]!=reference.getInt())throw new AssertionError("fila "+i);
   if(g.R[11]!=body+20*(i+1)||g.R[12]!=n-i)throw new AssertionError("cursor "+i);
  }
  System.out.println("PASS "+n+" filas y "+5*n+" campos exactos sin cartucho; prueba aislada");
 }
}
