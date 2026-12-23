module Main where

data Unit = Unit

foreign import force :: forall a. (Unit -> a) -> a

-- Forced mutual initialization cycle compiles via $runtime_lazy and throws ReferenceError at runtime
a :: Int
a = force (\_ -> b)

b :: Int
b = force (\_ -> a)
